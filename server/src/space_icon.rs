use std::io::Cursor;

use base64::{engine::general_purpose::STANDARD, Engine};
use image::{
    codecs::png::{PngDecoder, PngEncoder},
    DynamicImage, ImageDecoder, ImageEncoder, Limits,
};

pub(crate) const INVALID_ICON: &str = "空间图标无效，请重新选择或导入图片。";

pub(crate) fn normalize(icon: &str) -> Option<String> {
    if matches!(
        icon,
        "" | "code"
            | "book"
            | "flask"
            | "database"
            | "cpu"
            | "wrench"
            | "rocket"
            | "layers"
            | "leaf"
            | "compass"
            | "lightbulb"
            | "palette"
    ) {
        return Some(icon.to_owned());
    }
    let encoded = icon
        .strip_prefix("png:")
        .filter(|value| value.len() <= 6000)?;
    let source = STANDARD.decode(encoded).ok()?;
    let mut limits = Limits::default();
    limits.max_image_width = Some(32);
    limits.max_image_height = Some(32);
    limits.max_alloc = Some(256 * 1024);
    let decoder = PngDecoder::with_limits(Cursor::new(source), limits).ok()?;
    if decoder.dimensions() != (32, 32) {
        return None;
    }
    let pixels = DynamicImage::from_decoder(decoder).ok()?.into_rgba8();
    let mut png = Vec::new();
    PngEncoder::new(&mut png)
        .write_image(pixels.as_raw(), 32, 32, image::ExtendedColorType::Rgba8)
        .ok()?;
    let encoded = STANDARD.encode(png);
    (encoded.len() <= 6000).then(|| format!("png:{encoded}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        extract::{Path, State},
        http::StatusCode,
        Json,
    };
    use std::sync::{Arc, Mutex};

    #[test]
    fn only_presets_and_small_real_pngs_are_accepted() {
        for invalid in [
            "https://example.com/icon.svg",
            "png:PHN2Zy8+",
            "png:////",
            "other",
        ] {
            assert!(normalize(invalid).is_none());
        }
        assert!(normalize(&format!("png:{}", "A".repeat(6001))).is_none());
        assert_eq!(normalize("code").as_deref(), Some("code"));
        assert_eq!(normalize("").as_deref(), Some(""));
        for size in [32, 64, 4096] {
            let mut png = Vec::new();
            PngEncoder::new(&mut png)
                .write_image(
                    &vec![50; size as usize * size as usize],
                    size,
                    size,
                    image::ExtendedColorType::L8,
                )
                .unwrap();
            let icon = format!("png:{}", STANDARD.encode(png));
            assert_eq!(normalize(&icon).is_some(), size == 32);
        }
    }

    #[tokio::test]
    async fn space_api_and_archive_keep_valid_icons_and_reject_invalid_replacements() {
        let db = Arc::new(Mutex::new(crate::db::Database::new_in_memory().unwrap()));
        let mut png = Vec::new();
        PngEncoder::new(&mut png)
            .write_image(&[80; 32 * 32], 32, 32, image::ExtendedColorType::L8)
            .unwrap();
        let icon = format!("png:{}", STANDARD.encode(png));
        let Json(created) = crate::knowledge::create_project(
            State(Arc::clone(&db)),
            Json(
                serde_json::from_value(serde_json::json!({
                    "name": "test-space", "kind": "topic", "icon": icon,
                }))
                .unwrap(),
            ),
        )
        .await
        .unwrap();
        assert_eq!(Some(created.icon.clone()), normalize(&icon));
        let rejected = crate::knowledge::update_space(
            State(Arc::clone(&db)),
            Path("test-space".into()),
            Json(serde_json::from_value(serde_json::json!({
                "name": "test-space", "kind": "topic", "icon": "data:image/svg+xml;base64,PHN2Zy8+",
            })).unwrap()),
        ).await.unwrap_err();
        assert_eq!(rejected.0, StatusCode::BAD_REQUEST);

        let archive = db.lock().unwrap().portable_archive().export_json().unwrap();
        let mut restored = crate::db::Database::new_in_memory().unwrap();
        restored.portable_archive().import_json(archive).unwrap();
        assert_eq!(
            restored
                .knowledge()
                .find_space("test-space")
                .unwrap()
                .unwrap()
                .icon,
            created.icon
        );
        let updated = restored
            .knowledge()
            .update_space("test-space", "test-space", "topic", "", Some(""))
            .unwrap()
            .unwrap();
        assert!(updated.icon.is_empty());
    }
}
