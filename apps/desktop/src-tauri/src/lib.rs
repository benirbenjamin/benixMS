use serde_json::json;

#[tauri::command]
fn app_info() -> serde_json::Value {
    json!({
        "name": "BenixMS",
        "version": env!("CARGO_PKG_VERSION"),
        "platform": "desktop"
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::default().build())
        .invoke_handler(tauri::generate_handler![app_info])
        .run(tauri::generate_context!())
        .expect("error while running BenixMS");
}
