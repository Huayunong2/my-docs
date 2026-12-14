use crate::db::{ArticleChanges, ArticleDraft, Database};
use crate::helpers::run_blocking;
use crate::models::{
    ArticleListResponse, ArticleSummary, CreateArticlePayload, ListQuery, SearchQuery, TodayQuery,
    UpdateArticlePayload,
};
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Json, Response};
use std::sync::{Arc, Mutex};

use serde_json::Value;
type AppState = Arc<Mutex<Database>>;
type HttpError = (StatusCode, String);

pub(crate) async fn create_article(
    State(db): State<AppState>,
    Json(payload): Json<CreateArticlePayload>,
) -> Result<Json<Value>, HttpError> {
    run_blocking(move || {
        let mut db = db.lock().map_err(lock_error)?;
        if let Some(expected) = payload.expected_revision {
            if expected != "absent" || db.occupied(&payload.date).map_err(storage_error)? {
                return Err((StatusCode::CONFLICT, "conflict".into()));
            }
        }
        let a = db
            .articles()
            .save(ArticleDraft {
                date: payload.date,
                title: payload.title,
                content: payload.content,
                mood: payload.mood,
                tags: payload.tags.unwrap_or_default(),
                spaces: payload.spaces.unwrap_or_default(),
            })
            .map_err(storage_error)?;
        db.article_value(&a).map(Json).map_err(storage_error)
    })
    .await
}

pub(crate) async fn update_article(
    State(db): State<AppState>,
    Path(id): Path<String>,
    Json(payload): Json<UpdateArticlePayload>,
) -> Result<Json<Value>, HttpError> {
    run_blocking(move || {
        let mut db = db.lock().map_err(lock_error)?;
        if let Some(expected) = payload.expected_revision {
            if db
                .articles()
                .find_by_id(&id)
                .map_err(storage_error)?
                .as_ref()
                .map(crate::db::agent::revision)
                .as_ref()
                != Some(&expected)
            {
                return Err((StatusCode::CONFLICT, "conflict".into()));
            }
        }
        let a = db
            .articles()
            .update(
                &id,
                ArticleChanges {
                    title: payload.title,
                    content: payload.content,
                    mood: payload.mood,
                    tags: payload.tags,
                    spaces: payload.spaces,
                },
            )
            .map_err(storage_error)?
            .ok_or_else(|| (StatusCode::NOT_FOUND, "Not found".into()))?;
        db.article_value(&a).map(Json).map_err(storage_error)
    })
    .await
}

pub(crate) async fn delete_article(
    State(db): State<AppState>,
    Path(id): Path<String>,
) -> Result<StatusCode, HttpError> {
    run_blocking(move || {
        let mut db = db.lock().map_err(lock_error)?;
        if db.articles().delete(&id).map_err(storage_error)? {
            Ok(StatusCode::NO_CONTENT)
        } else {
            Err((StatusCode::NOT_FOUND, "Not found".into()))
        }
    })
    .await
}

pub(crate) async fn restore_article(
    State(db): State<AppState>,
    Path(id): Path<String>,
) -> Result<StatusCode, HttpError> {
    run_blocking(move || {
        let mut db = db.lock().map_err(lock_error)?;
        if db.articles().restore(&id).map_err(storage_error)? {
            Ok(StatusCode::NO_CONTENT)
        } else {
            Err((StatusCode::NOT_FOUND, "Not found".into()))
        }
    })
    .await
}

pub(crate) async fn get_article(
    State(db): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Value>, HttpError> {
    run_blocking(move || {
        let mut db = db.lock().map_err(lock_error)?;
        let a = db
            .articles()
            .find_by_id(&id)
            .map_err(storage_error)?
            .ok_or_else(|| (StatusCode::NOT_FOUND, "Not found".into()))?;
        db.article_value(&a).map(Json).map_err(storage_error)
    })
    .await
}

pub(crate) async fn get_today_article(
    State(db): State<AppState>,
    Query(query): Query<TodayQuery>,
) -> Result<Response, HttpError> {
    run_blocking(move || {
        let mut db = db.lock().map_err(lock_error)?;
        let a = db
            .articles()
            .find_by_date(&query.date)
            .map_err(storage_error)?;
        let value = a
            .as_ref()
            .map(|a| db.article_value(a))
            .transpose()
            .map_err(storage_error)?;
        let rev = value
            .as_ref()
            .and_then(|v| v["revision"].as_str())
            .unwrap_or("absent");
        if query.known.as_deref() == Some(rev) {
            return Ok(StatusCode::NO_CONTENT.into_response());
        }
        Ok(Json(value).into_response())
    })
    .await
}

pub(crate) async fn list_articles(
    State(db): State<AppState>,
    Query(query): Query<ListQuery>,
) -> Result<Response, HttpError> {
    run_blocking(move || {
        let mut db = db.lock().map_err(lock_error)?;
        let response = db
            .articles()
            .list_page(query.page.unwrap_or(1), query.page_size.unwrap_or(20))
            .map_err(storage_error)?;
        if query.include_meta {
            Ok(Json(response).into_response())
        } else {
            Ok(Json(response.items).into_response())
        }
    })
    .await
}

pub(crate) async fn list_deleted_articles(
    State(db): State<AppState>,
    Query(query): Query<ListQuery>,
) -> Result<Json<ArticleListResponse>, HttpError> {
    run_blocking(move || {
        let mut db = db.lock().map_err(lock_error)?;
        db.articles()
            .list_trash(query.page.unwrap_or(1), query.page_size.unwrap_or(20))
            .map(Json)
            .map_err(storage_error)
    })
    .await
}

pub(crate) async fn list_space_articles(
    State(db): State<AppState>,
    Path(space): Path<String>,
    Query(query): Query<ListQuery>,
) -> Result<Json<Vec<ArticleSummary>>, HttpError> {
    run_blocking(move || {
        let mut db = db.lock().map_err(lock_error)?;
        db.articles()
            .list_by_space(
                &space,
                query.page.unwrap_or(1),
                query.page_size.unwrap_or(12),
            )
            .map(Json)
            .map_err(storage_error)
    })
    .await
}

pub(crate) async fn search_articles(
    State(db): State<AppState>,
    Query(query): Query<SearchQuery>,
) -> Result<Json<Vec<ArticleSummary>>, HttpError> {
    run_blocking(move || {
        let mut db = db.lock().map_err(lock_error)?;
        db.articles()
            .search(&query.q)
            .map(Json)
            .map_err(storage_error)
    })
    .await
}

fn lock_error(error: std::sync::PoisonError<std::sync::MutexGuard<'_, Database>>) -> HttpError {
    (StatusCode::INTERNAL_SERVER_ERROR, error.to_string())
}

fn storage_error(error: rusqlite::Error) -> HttpError {
    (StatusCode::INTERNAL_SERVER_ERROR, error.to_string())
}

pub(crate) async fn article_tags(
    State(db): State<AppState>,
) -> Result<Json<Vec<String>>, HttpError> {
    run_blocking(move || {
        let db = db.lock().map_err(lock_error)?;
        db.recent_article_tags().map(Json).map_err(storage_error)
    })
    .await
}
