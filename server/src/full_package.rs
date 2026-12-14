use crate::db::{ArchiveImportError, Database};
use chrono::Local;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::path::Path;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

const PACKAGE_FORMAT_VERSION: u32 = 1;
const MAX_PACKAGE_MANIFEST_BYTES: u64 = 16 * 1024 * 1024;
const MAX_PACKAGE_DATA_BYTES: u64 = 512 * 1024 * 1024;
const MAX_PACKAGE_UNCOMPRESSED_BYTES: u64 = 768 * 1024 * 1024;
const MAX_LEGACY_ASSET_INDEX: usize = 1024;
const MAX_LEGACY_ASSET_ENTRIES: usize = MAX_LEGACY_ASSET_INDEX * 4;
const MAX_LEGACY_IMAGE_BYTES: u64 = 20 * 1024 * 1024;
const MAX_LEGACY_THUMBNAIL_BYTES: u64 = 2 * 1024 * 1024;

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PackageManifest {
    format_version: u32,
    data_file: String,
    summary: PackageSummary,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PackageSummary {
    article_count: usize,
    review_count: usize,
    knowledge_count: usize,
    date_range: String,
}

#[derive(Debug)]
pub(crate) enum PackageImportError {
    Invalid(String),
    Storage(String),
    Rollback(String),
}

impl PackageImportError {
    fn invalid(message: impl Into<String>) -> Self {
        Self::Invalid(message.into())
    }
}

fn summarize_archive_data(data: &Value) -> PackageSummary {
    let articles = data.get("articles").and_then(Value::as_array);
    let mut dates = articles
        .into_iter()
        .flatten()
        .filter_map(|article| article.get("date").and_then(Value::as_str))
        .collect::<Vec<_>>();
    dates.sort_unstable();
    let date_range = match (dates.first(), dates.last()) {
        (Some(first), Some(last)) if first == last => (*first).to_string(),
        (Some(first), Some(last)) => format!("{first} — {last}"),
        _ => "未标注日期".into(),
    };
    PackageSummary {
        article_count: articles.map_or(0, Vec::len),
        review_count: data
            .get("reviews")
            .and_then(Value::as_array)
            .map_or(0, Vec::len),
        knowledge_count: data
            .get("knowledge_cards")
            .and_then(Value::as_array)
            .map_or(0, Vec::len),
        date_range,
    }
}

pub(crate) fn write_package(db: &mut Database, output_path: &Path) -> Result<(), String> {
    if let Some(parent) = output_path.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let data = db
        .portable_archive()
        .export_json()
        .map_err(|error| error.to_string())?;
    let manifest = PackageManifest {
        format_version: PACKAGE_FORMAT_VERSION,
        data_file: "data.json".into(),
        summary: summarize_archive_data(&data),
    };
    let manifest_bytes = serde_json::to_vec(&manifest).map_err(|error| error.to_string())?;
    let file = OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(output_path)
        .map_err(|error| error.to_string())?;
    set_private_permissions(output_path)?;
    let mut zip = ZipWriter::new(file);
    let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    zip.start_file("manifest.json", stored)
        .map_err(|error| error.to_string())?;
    zip.write_all(&manifest_bytes)
        .map_err(|error| error.to_string())?;
    let deflated = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    zip.start_file("data.json", deflated)
        .map_err(|error| error.to_string())?;
    serde_json::to_writer(&mut zip, &data).map_err(|error| error.to_string())?;
    zip.finish().map_err(|error| error.to_string())?;
    Ok(())
}

pub(crate) fn import_package(
    db: &mut Database,
    package_path: &Path,
    snapshot_dir: &Path,
) -> Result<Value, PackageImportError> {
    let data = read_package(package_path)?;
    apply_package(db, data, snapshot_dir, false, None)
}
pub(crate) fn read_package(package_path: &Path) -> Result<Value, PackageImportError> {
    let file =
        File::open(package_path).map_err(|error| PackageImportError::Storage(error.to_string()))?;
    let mut archive = ZipArchive::new(file)
        .map_err(|_| PackageImportError::invalid("无法读取迁移包；文件可能已损坏。"))?;
    let manifest = read_manifest(&mut archive)?;
    validate_package_entries(&mut archive, &manifest)?;
    let data = {
        let entry = archive
            .by_name(&manifest.data_file)
            .map_err(|_| PackageImportError::invalid("迁移包缺少业务数据文件。"))?;
        let mut limited = entry.take(MAX_PACKAGE_DATA_BYTES + 1);
        let value = serde_json::from_reader(&mut limited)
            .map_err(|_| PackageImportError::invalid("迁移包业务数据格式无效。"))?;
        if limited.limit() == 0 {
            return Err(PackageImportError::invalid("迁移包业务数据超过 512 MiB。"));
        }
        value
    };
    if summarize_archive_data(&data) != manifest.summary {
        return Err(PackageImportError::invalid("迁移包摘要与业务数据不一致。"));
    }

    Ok(data)
}

pub(crate) fn apply_package(
    db: &mut Database,
    data: Value,
    snapshot_dir: &Path,
    replace: bool,
    expected: Option<&str>,
) -> Result<Value, PackageImportError> {
    let snapshot_name = format!(
        "pre-full-package-{}-{}.db",
        Local::now().format("%Y%m%d-%H%M%S"),
        uuid::Uuid::new_v4().simple()
    );
    let snapshot_path = snapshot_dir.join(&snapshot_name);
    fs::create_dir_all(snapshot_dir)
        .map_err(|error| PackageImportError::Storage(error.to_string()))?;
    db.snapshot_to(snapshot_path.to_string_lossy().as_ref())
        .map_err(|error| {
            PackageImportError::Storage(format!("无法创建导入前服务器快照：{error}"))
        })?;
    set_private_permissions(&snapshot_path).map_err(PackageImportError::Storage)?;
    Database::verify_file(&snapshot_path)
        .map_err(|error| PackageImportError::Storage(format!("导入前快照校验失败：{error}")))?;

    let report = match db.portable_archive().import_json_mode(data, replace) {
        Ok(report) => report,
        Err(error) => {
            let message = error.to_string();
            let failure = match error {
                ArchiveImportError::Invalid(_) | ArchiveImportError::Json(_) => {
                    PackageImportError::Invalid(message)
                }
                ArchiveImportError::Storage(_) => PackageImportError::Storage(message),
            };
            return rollback(db, &snapshot_path, failure);
        }
    };

    if let Some(hash) = expected {
        if !db.verify_import(hash) {
            return rollback(
                db,
                &snapshot_path,
                PackageImportError::Storage("导入后校验失败，已回滚".into()),
            );
        }
    }
    Ok(serde_json::json!({
        "importedArticles": report.imported_articles,
        "importedReviews": report.imported_reviews,
        "importedKnowledgeCards": report.imported_knowledge_cards,
        "snapshotName": snapshot_name,
    }))
}

fn rollback<T>(
    db: &mut Database,
    snapshot_path: &Path,
    failure: PackageImportError,
) -> Result<T, PackageImportError> {
    db.restore_from_snapshot(snapshot_path).map_err(|error| {
        PackageImportError::Rollback(format!(
            "迁移包导入失败且自动回滚失败：{error}。请保留恢复点 {} 并停止继续写入。",
            snapshot_path.display()
        ))
    })?;
    Err(failure)
}

fn read_manifest(archive: &mut ZipArchive<File>) -> Result<PackageManifest, PackageImportError> {
    let mut entry = archive
        .by_name("manifest.json")
        .map_err(|_| PackageImportError::invalid("迁移包缺少 manifest.json。"))?;
    if entry.size() > MAX_PACKAGE_MANIFEST_BYTES {
        return Err(PackageImportError::invalid("迁移包清单超过 16 MiB。"));
    }
    let mut bytes = Vec::with_capacity(entry.size() as usize);
    entry
        .by_ref()
        .take(MAX_PACKAGE_MANIFEST_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| PackageImportError::invalid("迁移包清单损坏。"))?;
    if bytes.len() as u64 > MAX_PACKAGE_MANIFEST_BYTES {
        return Err(PackageImportError::invalid("迁移包清单超过 16 MiB。"));
    }
    let manifest: PackageManifest = serde_json::from_slice(&bytes)
        .map_err(|_| PackageImportError::invalid("迁移包清单格式无效。"))?;
    if manifest.format_version != PACKAGE_FORMAT_VERSION {
        return Err(PackageImportError::invalid("不支持此迁移包版本。"));
    }
    if manifest.data_file != "data.json" {
        return Err(PackageImportError::invalid("迁移包业务数据路径无效。"));
    }
    Ok(manifest)
}

fn validate_package_entries(
    archive: &mut ZipArchive<File>,
    _manifest: &PackageManifest,
) -> Result<(), PackageImportError> {
    if archive.len() > MAX_LEGACY_ASSET_ENTRIES + 2 {
        return Err(PackageImportError::invalid("迁移包文件数量超过上限。"));
    }
    let mut found = HashSet::new();
    let mut total = 0u64;
    let mut legacy_asset_entries = 0usize;
    for index in 0..archive.len() {
        let mut entry = archive
            .by_index(index)
            .map_err(|_| PackageImportError::invalid("迁移包条目损坏。"))?;
        let name = entry.name().to_string();
        if entry.enclosed_name().is_none()
            || name.contains('\\')
            || name.starts_with('/')
            || entry.is_dir()
            || entry
                .unix_mode()
                .is_some_and(|mode| mode & 0o170000 == 0o120000)
            || !found.insert(name.clone())
        {
            return Err(PackageImportError::invalid(
                "迁移包包含重复文件或不安全路径。",
            ));
        }
        let max_entry = match name.as_str() {
            "manifest.json" => MAX_PACKAGE_MANIFEST_BYTES,
            "data.json" => MAX_PACKAGE_DATA_BYTES,
            _ if is_legacy_asset_entry(&name) => {
                legacy_asset_entries += 1;
                if legacy_asset_entries > MAX_LEGACY_ASSET_ENTRIES {
                    return Err(PackageImportError::invalid(
                        "旧迁移包中的图片数量超出上限。",
                    ));
                }
                if name.ends_with("-thumbnail") {
                    MAX_LEGACY_THUMBNAIL_BYTES
                } else {
                    MAX_LEGACY_IMAGE_BYTES
                }
            }
            _ => return Err(PackageImportError::invalid("迁移包包含未知文件。")),
        };
        let declared_size = entry.size();
        if declared_size > max_entry {
            return Err(PackageImportError::invalid(
                "迁移包条目超过单文件大小限制。",
            ));
        }
        total = total.saturating_add(declared_size);
        if total > MAX_PACKAGE_UNCOMPRESSED_BYTES {
            return Err(PackageImportError::invalid(
                "迁移包解压后的总大小超过安全上限。",
            ));
        }
        let actual_size = io::copy(&mut entry.by_ref().take(max_entry + 1), &mut io::sink())
            .map_err(|_| PackageImportError::invalid("迁移包条目校验失败。"))?;
        if actual_size > max_entry || actual_size != declared_size {
            return Err(PackageImportError::invalid("迁移包条目大小与清单不符。"));
        }
    }
    if !found.contains("manifest.json") || !found.contains("data.json") {
        return Err(PackageImportError::invalid(
            "迁移包缺少清单或业务数据文件。",
        ));
    }
    Ok(())
}

fn is_legacy_asset_entry(name: &str) -> bool {
    let Some(rest) = name.strip_prefix("wallpapers/assets/") else {
        return false;
    };
    let Some((index, variant)) = rest.split_once('/') else {
        return false;
    };
    let Ok(index) = index.parse::<usize>() else {
        return false;
    };
    index < MAX_LEGACY_ASSET_INDEX
        && matches!(
            variant,
            "desktop" | "mobile" | "desktop-thumbnail" | "mobile-thumbnail"
        )
}

fn set_private_permissions(path: &Path) -> Result<(), String> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o600))
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::ArticleDraft;

    fn temp_dir(label: &str) -> std::path::PathBuf {
        let temp_root = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .expect("repository root")
            .join(".tmp");
        fs::create_dir_all(&temp_root).expect("create repository temp directory");
        temp_root.join(format!("{label}-{}", uuid::Uuid::new_v4()))
    }

    fn write_test_package(
        path: &Path,
        data: &Value,
        legacy_fields: bool,
        extra_entry: Option<(&str, &[u8])>,
    ) {
        let mut manifest = serde_json::json!({
            "formatVersion": 1,
            "dataFile": "data.json",
            "summary": summarize_archive_data(data),
        });
        if legacy_fields {
            manifest["preferences"] = serde_json::json!({"retired": true});
            manifest["presets"] = serde_json::json!([]);
            manifest["assets"] = serde_json::json!([]);
        }
        let mut zip = ZipWriter::new(File::create(path).expect("create test ZIP"));
        let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
        zip.start_file("manifest.json", stored).unwrap();
        zip.write_all(&serde_json::to_vec(&manifest).unwrap())
            .unwrap();
        let deflated = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        zip.start_file("data.json", deflated).unwrap();
        serde_json::to_writer(&mut zip, data).unwrap();
        if let Some((name, bytes)) = extra_entry {
            zip.start_file(name, stored).unwrap();
            zip.write_all(bytes).unwrap();
        }
        zip.finish().unwrap();
    }

    #[test]
    fn export_contains_only_the_core_manifest_and_business_data() {
        let mut db = Database::new_in_memory().expect("database");
        let path = temp_dir("full-package-export");
        write_package(&mut db, &path).expect("write package");
        let mut archive = ZipArchive::new(File::open(&path).unwrap()).unwrap();
        let manifest = read_manifest(&mut archive).unwrap();
        assert_eq!(manifest.format_version, 1);
        assert_eq!(archive.len(), 2);
        let mut manifest_bytes = Vec::new();
        archive
            .by_name("manifest.json")
            .unwrap()
            .read_to_end(&mut manifest_bytes)
            .unwrap();
        let manifest_value: Value = serde_json::from_slice(&manifest_bytes).unwrap();
        assert!(manifest_value.get("assets").is_none());
        assert!(manifest_value.get("preferences").is_none());
        validate_package_entries(&mut archive, &manifest).unwrap();
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn imports_legacy_wallpaper_package_while_ignoring_wallpaper_payloads() {
        let temp = temp_dir("full-package-legacy-import");
        fs::create_dir_all(&temp).unwrap();
        let package = temp.join("legacy.zip");
        let mut source = Database::new_in_memory().unwrap();
        source
            .articles()
            .save(ArticleDraft {
                date: "2026-08-01".into(),
                title: "迁移记录".into(),
                content: "保留业务数据".into(),
                mood: "平静".into(),
                tags: vec![],
                spaces: vec![],
            })
            .unwrap();
        let data = source.portable_archive().export_json().unwrap();
        write_test_package(
            &package,
            &data,
            true,
            Some(("wallpapers/assets/0/desktop", b"legacy image")),
        );

        let mut target = Database::new_in_memory().unwrap();
        let result = import_package(&mut target, &package, &temp).unwrap();
        assert_eq!(result["importedArticles"], 1);
        assert!(result.get("wallpaperAssets").is_none());
        assert!(target
            .articles()
            .find_by_date("2026-08-01")
            .unwrap()
            .is_some());
        assert!(temp.join(result["snapshotName"].as_str().unwrap()).exists());
        fs::remove_dir_all(temp).unwrap();
    }

    #[test]
    fn replacement_restores_original_rows_when_postcheck_fails() {
        let temp = temp_dir("full-package-postcheck");
        let mut db = Database::new_in_memory().unwrap();
        let incoming = db.portable_archive().export_json().unwrap();
        db.articles()
            .save(ArticleDraft {
                date: "2026-01-02".into(),
                title: "before".into(),
                content: "text".into(),
                mood: String::new(),
                tags: vec![],
                spaces: vec!["Work".into()],
            })
            .unwrap();
        let before = db.portable_archive().export_json().unwrap();
        let instance = db.instance_id().unwrap();
        assert!(matches!(
            apply_package(&mut db, incoming, &temp, true, Some("invalid")),
            Err(PackageImportError::Storage(_))
        ));
        assert_eq!(db.portable_archive().export_json().unwrap(), before);
        assert_eq!(db.instance_id().unwrap(), instance);
        fs::remove_dir_all(temp).unwrap();
    }

    #[test]
    fn rejects_unknown_paths_and_rolls_back_invalid_business_data() {
        let temp = temp_dir("full-package-validation");
        fs::create_dir_all(&temp).unwrap();
        let mut target = Database::new_in_memory().unwrap();
        let valid_data = target.portable_archive().export_json().unwrap();

        let unknown_path = temp.join("unknown.zip");
        write_test_package(
            &unknown_path,
            &valid_data,
            false,
            Some(("extra.txt", b"no")),
        );
        assert!(matches!(
            import_package(&mut target, &unknown_path, &temp),
            Err(PackageImportError::Invalid(_))
        ));
        assert_eq!(fs::read_dir(&temp).unwrap().count(), 1);

        let mut invalid_data = valid_data;
        invalid_data["articles"] = serde_json::json!("invalid");
        let invalid_package = temp.join("invalid-business-data.zip");
        write_test_package(&invalid_package, &invalid_data, false, None);
        let failure = import_package(&mut target, &invalid_package, &temp).unwrap_err();
        assert!(matches!(failure, PackageImportError::Invalid(_)));
        let snapshot_names = fs::read_dir(&temp)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect::<Vec<_>>();
        assert!(snapshot_names
            .iter()
            .any(|name| name.starts_with("pre-full-package-")));
        fs::remove_dir_all(temp).unwrap();
    }
}
