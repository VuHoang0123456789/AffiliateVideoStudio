from __future__ import annotations

import json
from pathlib import Path
from typing import Optional
from pydantic import BaseModel

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
WORKSPACE_DIR = ROOT_DIR / "workspace"
PROJECTS_DIR = WORKSPACE_DIR / "projects"
DOUYIN_DIR = WORKSPACE_DIR / "douyin"
EXPORTS_DIR = WORKSPACE_DIR / "exports"
SETTINGS_PATH = WORKSPACE_DIR / "settings.json"

for d in (WORKSPACE_DIR, PROJECTS_DIR, DOUYIN_DIR, EXPORTS_DIR):
    d.mkdir(parents=True, exist_ok=True)


class StudioSettings(BaseModel):
    # LLM settings
    llm_provider: str = "gemini"  # "gemini" | "openai"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    openai_base_url: str = "https://api.openai.com/v1"
    openai_api_key: str = ""
    openai_model: str = "gpt-4o-mini"

    # TTS settings
    default_voice: str = "vi-VN-HoaiMyNeural"
    default_voice_rate: str = "+5%"

    # Official Affiliate API credentials (Mode 2 - With Account)
    shopee_app_id: str = ""
    shopee_app_secret: str = ""
    accesstrade_token: str = ""
    tiktok_shop_token: str = ""


def load_settings() -> StudioSettings:
    if SETTINGS_PATH.exists():
        try:
            data = json.loads(SETTINGS_PATH.read_text(encoding="utf-8"))
            return StudioSettings(**data)
        except Exception:
            pass
    return StudioSettings()


def save_settings(settings: StudioSettings) -> StudioSettings:
    SETTINGS_PATH.write_text(
        json.dumps(settings.model_dump(), ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return settings
