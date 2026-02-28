//! perry-prisma: Native Rust implementation of Prisma ORM using sqlx + MySQL.
//!
//! Implements a JSON query protocol:
//!   TypeScript → JSON string → FFI → Rust dispatcher → sqlx → JSON result → TypeScript
//!
//! Model metadata is generated at build time from prisma/schema.prisma by build.rs.

// Pull in the generated model metadata from build.rs
include!(concat!(env!("OUT_DIR"), "/generated_models.rs"));

use once_cell::sync::Lazy;
use serde::Deserialize;

// ─── Perry runtime types (extern declarations to avoid duplicate symbols) ────
// These are resolved at link time from the host perry runtime.

#[repr(C)]
pub struct StringHeader {
    pub length: u32,
    pub capacity: u32,
}

const POINTER_TAG: u64 = 0x7FFF_0000_0000_0000;
const POINTER_MASK: u64 = 0x0000_FFFF_FFFF_FFFF;

extern "C" {
    pub fn js_string_from_bytes(data: *const u8, len: u32) -> *mut StringHeader;
}
use serde_json::Value;
use sqlx::{mysql::MySqlPool, Column, Row};
use tokio::runtime::Runtime;


// ─── Global Tokio Runtime ────────────────────────────────────────────────────

static RT: Lazy<Runtime> = Lazy::new(|| {
    Runtime::new().expect("[perry-prisma] Failed to create Tokio runtime")
});

// ─── Connection / Transaction pools ──────────────────────────────────────────

struct PoolHandle {
    pool: MySqlPool,
    url: String,
}

// ─── Query Protocol ──────────────────────────────────────────────────────────

#[derive(Debug, Deserialize)]
struct Query {
    handle: Option<f64>,
    model: String,
    operation: String,
    args: Option<Value>,
}

#[derive(Debug, Deserialize)]
struct ConnectConfig {
    url: Option<String>,
}

#[derive(Debug, Deserialize)]
struct TxEndConfig {
    handle: Option<f64>,
    commit: Option<bool>,
}

// ─── String helpers ───────────────────────────────────────────────────────────

unsafe fn read_string(ptr: *const StringHeader) -> Option<String> {
    if ptr.is_null() {
        return None;
    }
    let len = (*ptr).length as usize;
    let data_ptr = (ptr as *const u8).add(std::mem::size_of::<StringHeader>());
    let bytes = std::slice::from_raw_parts(data_ptr, len);
    std::str::from_utf8(bytes).ok().map(|s| s.to_string())
}

/// Return a string value as a NaN-boxed i64 for direct FFI return.
fn make_js_string(s: &str) -> i64 {
    unsafe {
        let ptr = js_string_from_bytes(s.as_ptr(), s.len() as u32);
        (POINTER_TAG | (ptr as u64 & POINTER_MASK)) as i64
    }
}


// ─── SQL query builder ────────────────────────────────────────────────────────

/// Build a WHERE clause from a Prisma `where` arg.
/// Supports flat field equality and AND/OR/NOT recursion.
fn build_where(
    where_val: &Value,
    model_def: Option<&ModelDef>,
    params: &mut Vec<Value>,
) -> String {
    match where_val {
        Value::Object(map) => {
            let mut clauses: Vec<String> = Vec::new();
            for (key, val) in map {
                match key.as_str() {
                    "AND" => {
                        if let Value::Array(arr) = val {
                            let sub: Vec<String> = arr
                                .iter()
                                .map(|v| build_where(v, model_def, params))
                                .filter(|s| !s.is_empty())
                                .collect();
                            if !sub.is_empty() {
                                clauses.push(format!("({})", sub.join(" AND ")));
                            }
                        }
                    }
                    "OR" => {
                        if let Value::Array(arr) = val {
                            let sub: Vec<String> = arr
                                .iter()
                                .map(|v| build_where(v, model_def, params))
                                .filter(|s| !s.is_empty())
                                .collect();
                            if !sub.is_empty() {
                                clauses.push(format!("({})", sub.join(" OR ")));
                            }
                        }
                    }
                    "NOT" => {
                        let sub = build_where(val, model_def, params);
                        if !sub.is_empty() {
                            clauses.push(format!("NOT ({})", sub));
                        }
                    }
                    field_name => {
                        // Resolve column name from model metadata
                        let col = model_def
                            .and_then(|m| m.fields.iter().find(|f| f.name == field_name && !f.is_relation))
                            .map(|f| f.column)
                            .unwrap_or(field_name);

                        match val {
                            Value::Object(filter) => {
                                // Operator filters: { gt: ..., lt: ..., in: [...], contains: ..., etc }
                                for (op, op_val) in filter {
                                    match op.as_str() {
                                        "equals" | "is" => {
                                            params.push(op_val.clone());
                                            clauses.push(format!("`{col}` = ?"));
                                        }
                                        "not" => {
                                            params.push(op_val.clone());
                                            clauses.push(format!("`{col}` != ?"));
                                        }
                                        "gt" => {
                                            params.push(op_val.clone());
                                            clauses.push(format!("`{col}` > ?"));
                                        }
                                        "gte" => {
                                            params.push(op_val.clone());
                                            clauses.push(format!("`{col}` >= ?"));
                                        }
                                        "lt" => {
                                            params.push(op_val.clone());
                                            clauses.push(format!("`{col}` < ?"));
                                        }
                                        "lte" => {
                                            params.push(op_val.clone());
                                            clauses.push(format!("`{col}` <= ?"));
                                        }
                                        "in" => {
                                            if let Value::Array(arr) = op_val {
                                                if arr.is_empty() {
                                                    clauses.push("1=0".to_string());
                                                } else {
                                                    let placeholders = arr.iter().map(|_| "?").collect::<Vec<_>>().join(", ");
                                                    for v in arr { params.push(v.clone()); }
                                                    clauses.push(format!("`{col}` IN ({placeholders})"));
                                                }
                                            }
                                        }
                                        "notIn" => {
                                            if let Value::Array(arr) = op_val {
                                                if !arr.is_empty() {
                                                    let placeholders = arr.iter().map(|_| "?").collect::<Vec<_>>().join(", ");
                                                    for v in arr { params.push(v.clone()); }
                                                    clauses.push(format!("`{col}` NOT IN ({placeholders})"));
                                                }
                                            }
                                        }
                                        "contains" => {
                                            if let Value::String(s) = op_val {
                                                params.push(Value::String(format!("%{s}%")));
                                                clauses.push(format!("`{col}` LIKE ?"));
                                            }
                                        }
                                        "startsWith" => {
                                            if let Value::String(s) = op_val {
                                                params.push(Value::String(format!("{s}%")));
                                                clauses.push(format!("`{col}` LIKE ?"));
                                            }
                                        }
                                        "endsWith" => {
                                            if let Value::String(s) = op_val {
                                                params.push(Value::String(format!("%{s}")));
                                                clauses.push(format!("`{col}` LIKE ?"));
                                            }
                                        }
                                        "isNull" | "isEmpty" => {
                                            clauses.push(format!("`{col}` IS NULL"));
                                        }
                                        "isNotNull" | "isNotEmpty" => {
                                            clauses.push(format!("`{col}` IS NOT NULL"));
                                        }
                                        _ => {}
                                    }
                                }
                            }
                            Value::Null => {
                                clauses.push(format!("`{col}` IS NULL"));
                            }
                            _ => {
                                params.push(val.clone());
                                clauses.push(format!("`{col}` = ?"));
                            }
                        }
                    }
                }
            }
            if clauses.is_empty() {
                String::new()
            } else {
                clauses.join(" AND ")
            }
        }
        _ => String::new(),
    }
}

/// Build ORDER BY clause from a Prisma `orderBy` arg.
fn build_order_by(order_by: &Value, model_def: Option<&ModelDef>) -> String {
    let pairs: Vec<(String, String)> = match order_by {
        Value::Object(map) => map
            .iter()
            .map(|(k, v)| (k.clone(), v.as_str().unwrap_or("asc").to_string()))
            .collect(),
        Value::Array(arr) => arr
            .iter()
            .filter_map(|v| v.as_object())
            .flat_map(|m| m.iter().map(|(k, v)| (k.clone(), v.as_str().unwrap_or("asc").to_string())))
            .collect(),
        _ => return String::new(),
    };

    if pairs.is_empty() {
        return String::new();
    }

    let parts: Vec<String> = pairs
        .into_iter()
        .map(|(field, dir)| {
            let col = model_def
                .and_then(|m| m.fields.iter().find(|f| f.name == field && !f.is_relation))
                .map(|f| f.column)
                .unwrap_or(field.as_str());
            let dir_sql = if dir.to_lowercase() == "desc" { "DESC" } else { "ASC" };
            format!("`{col}` {dir_sql}")
        })
        .collect();

    format!("ORDER BY {}", parts.join(", "))
}

/// Determine which columns to SELECT based on model fields (excludes relations).
fn build_select_cols(model_def: &ModelDef, select: Option<&Value>) -> String {
    if let Some(Value::Object(sel)) = select {
        // Explicit select — only include requested scalar fields
        let cols: Vec<String> = model_def
            .fields
            .iter()
            .filter(|f| !f.is_relation)
            .filter(|f| sel.get(f.name).and_then(|v| v.as_bool()).unwrap_or(false))
            .map(|f| format!("`{}`", f.column))
            .collect();
        if cols.is_empty() {
            "*".to_string()
        } else {
            cols.join(", ")
        }
    } else {
        // No select — return all scalar columns
        let cols: Vec<String> = model_def
            .fields
            .iter()
            .filter(|f| !f.is_relation)
            .map(|f| format!("`{}`", f.column))
            .collect();
        if cols.is_empty() { "*".to_string() } else { cols.join(", ") }
    }
}

// ─── Row → JSON conversion ───────────────────────────────────────────────────

/// Convert a sqlx MySqlRow to a serde_json::Value using model field metadata.
fn row_to_json(row: &sqlx::mysql::MySqlRow, model_def: &ModelDef) -> Value {
    let mut map = serde_json::Map::new();
    for field in model_def.fields.iter().filter(|f| !f.is_relation) {
        let col = field.column;
        let val: Value = match field.field_type {
            FieldType::String => row
                .try_get::<Option<String>, _>(col)
                .ok()
                .map(|v| v.map(Value::String).unwrap_or(Value::Null))
                .unwrap_or(Value::Null),
            FieldType::Int => row
                .try_get::<Option<i64>, _>(col)
                .ok()
                .map(|v| v.map(|n| Value::Number(n.into())).unwrap_or(Value::Null))
                .unwrap_or(Value::Null),
            FieldType::BigInt => row
                .try_get::<Option<i64>, _>(col)
                .ok()
                .map(|v| v.map(|n| Value::String(n.to_string())).unwrap_or(Value::Null))
                .unwrap_or(Value::Null),
            FieldType::Float => row
                .try_get::<Option<f64>, _>(col)
                .ok()
                .map(|v| {
                    v.and_then(|n| serde_json::Number::from_f64(n).map(Value::Number))
                        .unwrap_or(Value::Null)
                })
                .unwrap_or(Value::Null),
            FieldType::Decimal => {
                // Read DECIMAL via BigDecimal, convert to f64 for JSON
                row.try_get::<Option<bigdecimal::BigDecimal>, _>(col)
                    .ok()
                    .flatten()
                    .and_then(|bd| {
                        use bigdecimal::ToPrimitive;
                        bd.to_f64()
                    })
                    .and_then(|n| serde_json::Number::from_f64(n).map(Value::Number))
                    .unwrap_or(Value::Null)
            }
            FieldType::Boolean => row
                .try_get::<Option<i8>, _>(col)
                .ok()
                .map(|v| v.map(|n| Value::Bool(n != 0)).unwrap_or(Value::Null))
                .unwrap_or(Value::Null),
            FieldType::DateTime => row
                .try_get::<Option<chrono::DateTime<chrono::Utc>>, _>(col)
                .ok()
                .map(|v| {
                    v.map(|dt| Value::String(dt.to_rfc3339()))
                        .unwrap_or(Value::Null)
                })
                .unwrap_or(Value::Null),
            FieldType::Json => row
                .try_get::<Option<serde_json::Value>, _>(col)
                .ok()
                .map(|v| v.unwrap_or(Value::Null))
                .unwrap_or(Value::Null),
        };
        map.insert(field.name.to_string(), val);
    }
    Value::Object(map)
}

// ─── Query execution ──────────────────────────────────────────────────────────

async fn execute_query(pool: &MySqlPool, query: Query) -> Result<Value, String> {
    let args = query.args.unwrap_or(Value::Object(Default::default()));

    // Handle raw SQL operations
    if query.model == "__raw" {
        return execute_raw(pool, &query.operation, &args).await;
    }

    let model_def = find_model(&query.model)
        .ok_or_else(|| format!("Unknown model: {}", query.model))?;

    let table = model_def.table;

    match query.operation.as_str() {
        "findMany" => find_many(pool, model_def, table, &args).await,
        "findFirst" => find_first(pool, model_def, table, &args).await,
        "findUnique" => find_unique(pool, model_def, table, &args).await,
        "create" => create_record(pool, model_def, table, &args).await,
        "update" => update_record(pool, model_def, table, &args).await,
        "upsert" => upsert_record(pool, model_def, table, &args).await,
        "delete" => delete_record(pool, model_def, table, &args).await,
        "deleteMany" => delete_many(pool, model_def, table, &args).await,
        "updateMany" => update_many(pool, model_def, table, &args).await,
        "createMany" => create_many(pool, model_def, table, &args).await,
        "count" => count_records(pool, model_def, table, &args).await,
        op => Err(format!("Unsupported operation: {op}")),
    }
}

async fn execute_raw(pool: &MySqlPool, operation: &str, args: &Value) -> Result<Value, String> {
    let sql = args.get("sql").and_then(|v| v.as_str()).unwrap_or("").to_string();
    // values binding for raw queries is complex; we execute without binding for now
    match operation {
        "executeRaw" => {
            let result = sqlx::query(&sql).execute(pool).await
                .map_err(|e| format!("Raw execute error: {e}"))?;
            Ok(Value::Number((result.rows_affected() as i64).into()))
        }
        "queryRaw" => {
            let rows = sqlx::query(&sql).fetch_all(pool).await
                .map_err(|e| format!("Raw query error: {e}"))?;
            let results: Vec<Value> = rows.iter().map(|row| {
                let mut map = serde_json::Map::new();
                for (i, col) in row.columns().iter().enumerate() {
                    let val: Value = row.try_get::<Option<String>, _>(i)
                        .ok()
                        .map(|v| v.map(Value::String).unwrap_or(Value::Null))
                        .unwrap_or(Value::Null);
                    map.insert(col.name().to_string(), val);
                }
                Value::Object(map)
            }).collect();
            Ok(Value::Array(results))
        }
        _ => Err(format!("Unknown raw operation: {operation}")),
    }
}

async fn find_many(pool: &MySqlPool, model: &ModelDef, table: &str, args: &Value) -> Result<Value, String> {
    let mut params: Vec<Value> = Vec::new();

    let select_cols = build_select_cols(model, args.get("select"));

    let where_clause = args.get("where")
        .map(|w| {
            let clause = build_where(w, Some(model), &mut params);
            if clause.is_empty() { String::new() } else { format!("WHERE {clause}") }
        })
        .unwrap_or_default();

    let order_by = args.get("orderBy")
        .map(|o| build_order_by(o, Some(model)))
        .unwrap_or_default();

    let limit = args.get("take").and_then(|v| v.as_i64());
    let offset = args.get("skip").and_then(|v| v.as_i64()).unwrap_or(0);

    let limit_clause = match limit {
        Some(n) => format!("LIMIT {n} OFFSET {offset}"),
        None if offset > 0 => format!("LIMIT 18446744073709551615 OFFSET {offset}"),
        None => String::new(),
    };

    let sql = format!("SELECT {select_cols} FROM `{table}` {where_clause} {order_by} {limit_clause}");

    let mut q = sqlx::query(&sql);
    for p in &params {
        q = bind_param(q, p);
    }

    let rows = q.fetch_all(pool).await.map_err(|e| format!("findMany error: {e}"))?;
    let results: Vec<Value> = rows.iter().map(|r| row_to_json(r, model)).collect();
    Ok(Value::Array(results))
}

async fn find_first(pool: &MySqlPool, model: &ModelDef, table: &str, args: &Value) -> Result<Value, String> {
    let mut args_with_take = args.as_object().cloned().unwrap_or_default();
    args_with_take.insert("take".to_string(), Value::Number(1.into()));
    let result = find_many(pool, model, table, &Value::Object(args_with_take)).await?;
    Ok(result.as_array().and_then(|arr| arr.first().cloned()).unwrap_or(Value::Null))
}

async fn find_unique(pool: &MySqlPool, model: &ModelDef, table: &str, args: &Value) -> Result<Value, String> {
    find_first(pool, model, table, args).await
}

async fn create_record(pool: &MySqlPool, model: &ModelDef, table: &str, args: &Value) -> Result<Value, String> {
    let data = args.get("data")
        .and_then(|d| d.as_object())
        .ok_or("create: missing data")?;

    // Filter to scalar, non-relation fields that are present in data
    let fields: Vec<(&str, &Value)> = data
        .iter()
        .filter_map(|(k, v)| {
            model.fields.iter()
                .find(|f| f.name == k.as_str() && !f.is_relation)
                .map(|f| (f.column, v))
        })
        .collect();

    if fields.is_empty() {
        return Err("create: no scalar data fields provided".to_string());
    }

    let cols = fields.iter().map(|(c, _)| format!("`{c}`")).collect::<Vec<_>>().join(", ");
    let placeholders = fields.iter().map(|_| "?").collect::<Vec<_>>().join(", ");
    let sql = format!("INSERT INTO `{table}` ({cols}) VALUES ({placeholders})");

    let mut q = sqlx::query(&sql);
    for (_, v) in &fields { q = bind_param(q, v); }

    let result = q.execute(pool).await.map_err(|e| format!("create error: {e}"))?;
    let last_id = result.last_insert_id();

    // Return the created record — use last_insert_id if @id is auto-increment int,
    // otherwise look up by the provided id field.
    let id_field = model.fields.iter().find(|f| f.is_id);
    let fetch_where = if let Some(id_f) = id_field {
        if let Some(id_val) = data.get(id_f.name) {
            format!("WHERE `{}` = '{}'", id_f.column,
                id_val.as_str().unwrap_or(&id_val.to_string()))
        } else {
            format!("WHERE `{}` = {last_id}", id_f.column)
        }
    } else {
        format!("WHERE id = {last_id}")
    };

    let select_cols = build_select_cols(model, args.get("select"));
    let fetch_sql = format!("SELECT {select_cols} FROM `{table}` {fetch_where} LIMIT 1");
    let rows = sqlx::query(&fetch_sql).fetch_all(pool).await
        .map_err(|e| format!("create fetch error: {e}"))?;
    Ok(rows.first().map(|r| row_to_json(r, model)).unwrap_or(Value::Null))
}

async fn update_record(pool: &MySqlPool, model: &ModelDef, table: &str, args: &Value) -> Result<Value, String> {
    let data = args.get("data").and_then(|d| d.as_object())
        .ok_or("update: missing data")?;
    let where_val = args.get("where").ok_or("update: missing where")?;

    let set_fields: Vec<(&str, &Value)> = data
        .iter()
        .filter_map(|(k, v)| {
            model.fields.iter()
                .find(|f| f.name == k.as_str() && !f.is_relation)
                .map(|f| (f.column, v))
        })
        .collect();

    if set_fields.is_empty() {
        return Err("update: no scalar data fields".to_string());
    }

    let mut params: Vec<Value> = Vec::new();
    let set_clause = set_fields.iter()
        .map(|(c, v)| {
            params.push((*v).clone());
            format!("`{c}` = ?")
        })
        .collect::<Vec<_>>()
        .join(", ");

    let where_clause = build_where(where_val, Some(model), &mut params);
    let where_sql = if where_clause.is_empty() { String::new() } else { format!("WHERE {where_clause}") };

    let sql = format!("UPDATE `{table}` SET {set_clause} {where_sql}");
    let mut q = sqlx::query(&sql);
    for p in &params { q = bind_param(q, p); }
    q.execute(pool).await.map_err(|e| format!("update error: {e}"))?;

    // Re-fetch the updated record
    find_first(pool, model, table, &serde_json::json!({ "where": where_val, "select": args.get("select") })).await
}

async fn upsert_record(pool: &MySqlPool, model: &ModelDef, table: &str, args: &Value) -> Result<Value, String> {
    let where_val = args.get("where").ok_or("upsert: missing where")?;
    let create_data = args.get("create").ok_or("upsert: missing create")?;
    let update_data = args.get("update").ok_or("upsert: missing update")?;

    // Check if record exists
    let existing = find_first(pool, model, table,
        &serde_json::json!({ "where": where_val })).await?;

    if existing.is_null() {
        // Create — merge where + create fields
        let mut merged = serde_json::Map::new();
        if let Value::Object(w) = where_val { merged.extend(w.clone()); }
        if let Value::Object(c) = create_data { merged.extend(c.clone()); }
        create_record(pool, model, table,
            &serde_json::json!({ "data": Value::Object(merged), "select": args.get("select") })).await
    } else {
        // Update
        update_record(pool, model, table,
            &serde_json::json!({ "where": where_val, "data": update_data, "select": args.get("select") })).await
    }
}

async fn delete_record(pool: &MySqlPool, model: &ModelDef, table: &str, args: &Value) -> Result<Value, String> {
    let where_val = args.get("where").ok_or("delete: missing where")?;

    // Fetch the record first so we can return it
    let record = find_first(pool, model, table,
        &serde_json::json!({ "where": where_val, "select": args.get("select") })).await?;

    let mut params: Vec<Value> = Vec::new();
    let where_clause = build_where(where_val, Some(model), &mut params);
    let where_sql = if where_clause.is_empty() { String::new() } else { format!("WHERE {where_clause}") };

    let sql = format!("DELETE FROM `{table}` {where_sql}");
    let mut q = sqlx::query(&sql);
    for p in &params { q = bind_param(q, p); }
    q.execute(pool).await.map_err(|e| format!("delete error: {e}"))?;

    Ok(record)
}

async fn delete_many(pool: &MySqlPool, model: &ModelDef, table: &str, args: &Value) -> Result<Value, String> {
    let mut params: Vec<Value> = Vec::new();
    let where_clause = args.get("where")
        .map(|w| build_where(w, Some(model), &mut params))
        .unwrap_or_default();
    let where_sql = if where_clause.is_empty() { String::new() } else { format!("WHERE {where_clause}") };

    let sql = format!("DELETE FROM `{table}` {where_sql}");
    let mut q = sqlx::query(&sql);
    for p in &params { q = bind_param(q, p); }
    let result = q.execute(pool).await.map_err(|e| format!("deleteMany error: {e}"))?;

    Ok(serde_json::json!({ "count": result.rows_affected() }))
}

async fn update_many(pool: &MySqlPool, model: &ModelDef, table: &str, args: &Value) -> Result<Value, String> {
    let data = args.get("data").and_then(|d| d.as_object())
        .ok_or("updateMany: missing data")?;

    let set_fields: Vec<(&str, &Value)> = data
        .iter()
        .filter_map(|(k, v)| {
            model.fields.iter()
                .find(|f| f.name == k.as_str() && !f.is_relation)
                .map(|f| (f.column, v))
        })
        .collect();

    if set_fields.is_empty() {
        return Ok(serde_json::json!({ "count": 0 }));
    }

    let mut params: Vec<Value> = Vec::new();
    let set_clause = set_fields.iter()
        .map(|(c, v)| { params.push((*v).clone()); format!("`{c}` = ?") })
        .collect::<Vec<_>>()
        .join(", ");

    let where_clause = args.get("where")
        .map(|w| build_where(w, Some(model), &mut params))
        .unwrap_or_default();
    let where_sql = if where_clause.is_empty() { String::new() } else { format!("WHERE {where_clause}") };

    let sql = format!("UPDATE `{table}` SET {set_clause} {where_sql}");
    let mut q = sqlx::query(&sql);
    for p in &params { q = bind_param(q, p); }
    let result = q.execute(pool).await.map_err(|e| format!("updateMany error: {e}"))?;

    Ok(serde_json::json!({ "count": result.rows_affected() }))
}

async fn create_many(pool: &MySqlPool, model: &ModelDef, table: &str, args: &Value) -> Result<Value, String> {
    let data_arr = args.get("data").and_then(|d| d.as_array())
        .ok_or("createMany: data must be an array")?;

    let skip_duplicates = args.get("skipDuplicates").and_then(|v| v.as_bool()).unwrap_or(false);
    let insert_keyword = if skip_duplicates { "INSERT IGNORE" } else { "INSERT" };

    let mut count: u64 = 0;
    for item in data_arr {
        let create_args = serde_json::json!({ "data": item });
        // Use create for each item, but with INSERT IGNORE semantics for skip_duplicates
        if skip_duplicates {
            if let Some(data) = item.as_object() {
                let fields: Vec<(&str, &Value)> = data
                    .iter()
                    .filter_map(|(k, v)| {
                        model.fields.iter()
                            .find(|f| f.name == k.as_str() && !f.is_relation)
                            .map(|f| (f.column, v))
                    })
                    .collect();

                if fields.is_empty() { continue; }
                let cols = fields.iter().map(|(c, _)| format!("`{c}`")).collect::<Vec<_>>().join(", ");
                let placeholders = fields.iter().map(|_| "?").collect::<Vec<_>>().join(", ");
                let sql = format!("{insert_keyword} INTO `{table}` ({cols}) VALUES ({placeholders})");
                let mut q = sqlx::query(&sql);
                for (_, v) in &fields { q = bind_param(q, v); }
                if let Ok(r) = q.execute(pool).await { count += r.rows_affected(); }
            }
        } else {
            create_record(pool, model, table, &create_args).await?;
            count += 1;
        }
    }

    Ok(serde_json::json!({ "count": count }))
}

async fn count_records(pool: &MySqlPool, model: &ModelDef, table: &str, args: &Value) -> Result<Value, String> {
    let mut params: Vec<Value> = Vec::new();
    let where_clause = args.get("where")
        .map(|w| build_where(w, Some(model), &mut params))
        .unwrap_or_default();
    let where_sql = if where_clause.is_empty() { String::new() } else { format!("WHERE {where_clause}") };

    let limit = args.get("take").and_then(|v| v.as_i64());
    let offset = args.get("skip").and_then(|v| v.as_i64()).unwrap_or(0);
    let limit_clause = match limit {
        Some(n) => format!("LIMIT {n} OFFSET {offset}"),
        None if offset > 0 => format!("LIMIT 18446744073709551615 OFFSET {offset}"),
        None => String::new(),
    };

    let sql = format!("SELECT COUNT(*) FROM `{table}` {where_sql} {limit_clause}");
    let mut q = sqlx::query(&sql);
    for p in &params { q = bind_param(q, p); }

    let row = q.fetch_one(pool).await.map_err(|e| format!("count error: {e}"))?;
    let count: i64 = row.try_get(0).unwrap_or(0);
    Ok(Value::Number(count.into()))
}

// ─── Parameter binding ────────────────────────────────────────────────────────

type QueryBuilder<'q> = sqlx::query::Query<'q, sqlx::MySql, sqlx::mysql::MySqlArguments>;

fn bind_param<'q>(q: QueryBuilder<'q>, val: &Value) -> QueryBuilder<'q> {
    match val {
        Value::Null => q.bind(Option::<String>::None),
        Value::Bool(b) => q.bind(*b as i8),
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                q.bind(i)
            } else if let Some(f) = n.as_f64() {
                q.bind(f)
            } else {
                q.bind(n.to_string())
            }
        }
        Value::String(s) => {
            // Convert ISO 8601 datetime to MySQL-compatible format
            if let Ok(dt) = chrono::DateTime::parse_from_rfc3339(s) {
                q.bind(dt.format("%Y-%m-%d %H:%M:%S%.3f").to_string())
            } else {
                q.bind(s.clone())
            }
        }
        // For JSON/Array values, serialize to string
        other => q.bind(other.to_string()),
    }
}

// ─── FFI Exports ─────────────────────────────────────────────────────────────

/// Connect to MySQL and return a pool handle as a JSON string.
/// Returns a NaN-boxed string: either a JSON number (the handle) or {"__error":"..."}.
#[no_mangle]
pub unsafe extern "C" fn prisma_connect(config_json: *const StringHeader) -> i64 {
    let json = match read_string(config_json) {
        Some(s) => s,
        None => {
            return make_js_string(r#"{"__error":"prisma_connect: null config"}"#);
        }
    };

    let config: ConnectConfig = match serde_json::from_str(&json) {
        Ok(c) => c,
        Err(e) => {
            let err = format!(r#"{{"__error":"prisma_connect: config parse error: {e}"}}"#);
            return make_js_string(&err);
        }
    };

    let url = config.url.as_deref()
        .or_else(|| std::option_env!("DATABASE_URL"))
        .unwrap_or("")
        .to_string();

    if url.is_empty() {
        return make_js_string(r#"{"__error":"prisma_connect: DATABASE_URL is not set"}"#);
    }

    let url_for_handle = url.clone();
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let result = RT.block_on(async { MySqlPool::connect(&url).await });
        let _ = tx.send(result);
    });

    match rx.recv() {
        Ok(Ok(pool)) => {
            let handle = Box::into_raw(Box::new(PoolHandle { pool, url: url_for_handle }));
            let handle_num = handle as usize as f64;
            make_js_string(&handle_num.to_string())
        }
        Ok(Err(e)) => {
            let err = format!(r#"{{"__error":"prisma_connect: DB error: {e}"}}"#);
            make_js_string(&err)
        }
        Err(e) => {
            let err = format!(r#"{{"__error":"prisma_connect: channel error: {e}"}}"#);
            make_js_string(&err)
        }
    }
}


/// Disconnect and free a pool handle.
/// Takes a JSON string containing the handle number. Returns a NaN-boxed string.
#[no_mangle]
pub unsafe extern "C" fn prisma_disconnect(handle_json: *const StringHeader) -> i64 {
    let handle_str = match read_string(handle_json) {
        Some(s) => s,
        None => return make_js_string("null"),
    };

    let handle_f64: f64 = handle_str.parse().unwrap_or(0.0);
    let handle_usize = handle_f64 as usize;

    if handle_usize == 0 {
        return make_js_string("null");
    }

    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        RT.block_on(async {
            unsafe {
                let pool_handle = Box::from_raw(handle_usize as *mut PoolHandle);
                pool_handle.pool.close().await;
            }
        });
        let _ = tx.send(());
    });
    let _ = rx.recv();

    make_js_string("null")
}

/// Execute a Prisma-style JSON query and return a JSON result string.
/// Takes a single JSON string containing { handle, model, operation, args }.
/// Returns a JSON result string directly (synchronous, blocks on the tokio runtime).
#[no_mangle]
pub unsafe extern "C" fn prisma_execute(
    payload_json: *const StringHeader,
) -> i64 {
    let json = match read_string(payload_json) {
        Some(s) => s,
        None => {
            return make_js_string(r#"{"__error":"prisma_execute: null payload"}"#);
        }
    };

    let query: Query = match serde_json::from_str(&json) {
        Ok(q) => q,
        Err(e) => {
            let err = format!(r#"{{"__error":"prisma_execute: query parse error: {e}"}}"#);
            return make_js_string(&err);
        }
    };

    let handle_f64 = query.handle.unwrap_or(0.0);
    let handle_ptr = handle_f64 as usize as *const PoolHandle;

    if handle_ptr.is_null() {
        return make_js_string(r#"{"__error":"prisma_execute: not connected"}"#);
    }

    let pool = &(*handle_ptr).pool;
    let pool = pool.clone();

    // Run query on a separate thread to avoid nesting Tokio runtimes
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let result = RT.block_on(async { execute_query(&pool, query).await });
        let _ = tx.send(result);
    });

    let result_str = match rx.recv() {
        Ok(Ok(val)) => serde_json::to_string(&val).unwrap_or_else(|_| "null".to_string()),
        Ok(Err(e)) => format!(r#"{{"__error":"prisma_execute: {e}"}}"#),
        Err(e) => format!(r#"{{"__error":"prisma_execute: channel error: {e}"}}"#),
    };

    make_js_string(&result_str)
}

/// Begin a transaction on the pool. Returns a JSON string with the transaction handle.
/// Takes a JSON string containing the pool handle number.
#[no_mangle]
pub unsafe extern "C" fn prisma_transaction_begin(handle_json: *const StringHeader) -> i64 {
    let handle_str = match read_string(handle_json) {
        Some(s) => s,
        None => return make_js_string(r#"{"__error":"prisma_transaction_begin: null handle"}"#),
    };

    let handle_f64: f64 = handle_str.parse().unwrap_or(0.0);
    let handle_usize = handle_f64 as usize;

    if handle_usize == 0 {
        return make_js_string(r#"{"__error":"prisma_transaction_begin: invalid pool handle"}"#);
    }

    let pool_handle = &(*(handle_usize as *const PoolHandle));
    let url = pool_handle.url.clone();

    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let result = RT.block_on(async {
            // Create a dedicated 1-connection pool for transaction isolation
            let tx_pool_opts = sqlx::pool::PoolOptions::<sqlx::MySql>::new()
                .max_connections(1)
                .min_connections(1);
            let tx_pool = match tx_pool_opts.connect(&url).await {
                Ok(p) => p,
                Err(e) => return Err(format!("prisma_transaction_begin: connect error: {e}")),
            };

            match tx_pool.acquire().await {
                Ok(mut conn) => {
                    if let Err(e) = sqlx::raw_sql("SET autocommit=0")
                        .execute(&mut *conn)
                        .await
                    {
                        return Err(format!("prisma_transaction_begin: {e}"));
                    }
                    if let Err(e) = sqlx::raw_sql("START TRANSACTION")
                        .execute(&mut *conn)
                        .await
                    {
                        return Err(format!("prisma_transaction_begin: {e}"));
                    }
                    let tx_handle = Box::into_raw(Box::new(PoolHandle { pool: tx_pool, url: url.clone() }));
                    Ok(tx_handle as usize)
                }
                Err(e) => Err(format!("prisma_transaction_begin: acquire error: {e}")),
            }
        });
        let _ = tx.send(result);
    });

    match rx.recv() {
        Ok(Ok(tx_usize)) => {
            let tx_num = tx_usize as f64;
            make_js_string(&tx_num.to_string())
        }
        Ok(Err(e)) => {
            let err = format!(r#"{{"__error":"{e}"}}"#);
            make_js_string(&err)
        }
        Err(e) => {
            let err = format!(r#"{{"__error":"prisma_transaction_begin: channel error: {e}"}}"#);
            make_js_string(&err)
        }
    }
}

/// Commit or roll back a transaction.
/// Takes a single JSON string containing { handle, commit }.
#[no_mangle]
pub unsafe extern "C" fn prisma_transaction_end(
    options_json: *const StringHeader,
) -> i64 {
    let options_str = read_string(options_json).unwrap_or_else(|| r#"{"commit":true}"#.to_string());

    let config: TxEndConfig = match serde_json::from_str(&options_str) {
        Ok(c) => c,
        Err(_) => TxEndConfig { handle: None, commit: Some(true) },
    };

    let tx_handle_f64 = config.handle.unwrap_or(0.0);
    let tx_handle_ptr = tx_handle_f64 as usize as *mut PoolHandle;

    if tx_handle_ptr.is_null() {
        return make_js_string("null");
    }

    let commit = config.commit.unwrap_or(true);
    let tx_handle_usize = tx_handle_ptr as usize;

    let (tx_ch, rx_ch) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        RT.block_on(async {
            unsafe {
                let tx = Box::from_raw(tx_handle_usize as *mut PoolHandle);
                let sql = if commit { "COMMIT" } else { "ROLLBACK" };
                if let Ok(mut conn) = tx.pool.acquire().await {
                    let _ = sqlx::raw_sql(sql).execute(&mut *conn).await;
                    let _ = sqlx::raw_sql("SET autocommit=1").execute(&mut *conn).await;
                }
            }
        });
        let _ = tx_ch.send(());
    });
    let _ = rx_ch.recv();

    make_js_string("null")
}
