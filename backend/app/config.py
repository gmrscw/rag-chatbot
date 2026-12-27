"""Settings, read from environment variables or the .env file in the project root."""

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_DIR = BACKEND_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=PROJECT_DIR / ".env", extra="ignore")

    groq_api_key: str = ""
    answer_model: str = "openai/gpt-oss-120b"
    planner_model: str = "openai/gpt-oss-20b"

    data_dir: Path = BACKEND_DIR / "data"
    frontend_dist: Path = PROJECT_DIR / "frontend" / "dist"
    database_url: str = ""  # defaults to SQLite inside data_dir
    qdrant_url: str = ""  # empty = embedded Qdrant inside data_dir

    dense_model: str = "BAAI/bge-small-en-v1.5"
    sparse_model: str = "Qdrant/bm25"
    rerank_model: str = "Xenova/ms-marco-MiniLM-L-6-v2"

    chunk_size: int = 900
    chunk_overlap: int = 150
    candidates: int = 20  # chunks fetched by hybrid search
    top_k: int = 6  # chunks kept after reranking
    overview_k: int = 12  # chunks sampled for "summarise this" questions
    max_upload_mb: int = 50

    @property
    def db_url(self) -> str:
        return self.database_url or f"sqlite:///{(self.data_dir / 'notes.db').as_posix()}"

    @property
    def upload_dir(self) -> Path:
        return self.data_dir / "uploads"


settings = Settings()
