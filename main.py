import os
from typing import Optional, Any
from fastapi import FastAPI, Query, HTTPException, Request
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
import httpx
from dotenv import load_dotenv

from aiogram import Bot, Dispatcher, types
from aiogram.filters import CommandStart
from aiogram.types import MenuButtonWebApp, WebAppInfo, InlineKeyboardMarkup, InlineKeyboardButton, Update
from aiogram.client.default import DefaultBotProperties
from aiogram.enums import ParseMode

load_dotenv()

USE_PRODUCTION = os.getenv("USE_PRODUCTION", "false").lower() == "true"
BASE_URL = os.getenv("PROD_BASE") if USE_PRODUCTION else os.getenv("DEMO_BASE", "https://dapi.stalzone.com")
BOT_TOKEN = os.getenv("BOT_TOKEN")
WEBAPP_URL = os.getenv("WEBAPP_URL", "")

app = FastAPI(title="STALZONE Auction Mini App")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

FRONTEND_DIR = os.path.dirname(__file__)
app.mount("/static", StaticFiles(directory=FRONTEND_DIR), name="static")


@app.get("/")
async def root():
    return FileResponse(os.path.join(FRONTEND_DIR, "index.html"))


async def api_get(path: str, params: dict = None) -> Any:
    url = f"{BASE_URL.rstrip('/')}/{path.lstrip('/')}"
    headers = {}
    token = (
        headers = {}
    client_id = os.getenv("CLIENT_ID")
    client_secret = os.getenv("CLIENT_SECRET")
    if client_id and client_secret:
        headers["Client-Id"] = client_id
        headers["Client-Secret"] = client_secret
    else:
        token = os.getenv("DEMO_TOKEN") or os.getenv("APP_TOKEN")
        if token:
            headers["Authorization"] = f"Bearer {token}"


@app.get("/api/status")
async def status():
    return {
        "mode": "production" if USE_PRODUCTION else "demo",
        "base_url": BASE_URL,
        "webapp_url": WEBAPP_URL or None,
        "has_token": bool(os.getenv("DEMO_TOKEN") or os.getenv("APP_TOKEN")),
    }


@app.get("/api/auction/{region}/{item_id}/lots")
async def get_lots(
    region: str,
    item_id: str,
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    sort: str = Query("buyout_price"),
    order: str = Query("asc"),
):
    return await api_get(
        f"/{region}/auction/{item_id}/lots",
        params={"limit": limit, "offset": offset, "sort": sort, "order": order},
    )


@app.get("/api/auction/{region}/{item_id}/history")
async def get_history(
    region: str,
    item_id: str,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    return await api_get(
        f"/{region}/auction/{item_id}/history",
        params={"limit": limit, "offset": offset},
    )


@app.get("/api/search")
async def search_items(q: str = Query(..., min_length=1)):
    KNOWN = {
        "zyv9": "zyv9",
        "тест": "zyv9",
        "test": "zyv9",
    }
    q_lower = q.lower().strip()
    results = []
    for name, item_id in KNOWN.items():
        if q_lower in name or name in q_lower:
            results.append({"id": item_id, "name": name})
    if not results:
        results.append({"id": q_lower.replace(" ", "_"), "name": q})
    return {"query": q, "results": results}


bot = None
dp = None

if BOT_TOKEN:
    bot = Bot(token=BOT_TOKEN, default=DefaultBotProperties(parse_mode=ParseMode.HTML))
    dp = Dispatcher()

    @dp.message(CommandStart())
    async def cmd_start(message: types.Message):
        if not WEBAPP_URL:
            await message.answer("WEBAPP_URL ещё не задан в Render.")
            return
        kb = InlineKeyboardMarkup(inline_keyboard=[[
            InlineKeyboardButton(text="Открыть аукцион", web_app=WebAppInfo(url=WEBAPP_URL))
        ]])
        await message.answer("Прототип аукциона <b>STALZONE</b>", reply_markup=kb)


@app.post("/webhook")
async def telegram_webhook(request: Request):
    if not bot or not dp:
        raise HTTPException(status_code=503, detail="Bot not configured")
    data = await request.json()
    update = Update.model_validate(data, context={"bot": bot})
    await dp.feed_update(bot, update)
    return {"ok": True}


@app.on_event("startup")
async def on_startup():
    if bot and WEBAPP_URL and "example.com" not in WEBAPP_URL:
        try:
            await bot.set_webhook(WEBAPP_URL.rstrip("/") + "/webhook")
        except Exception as e:
            print("Webhook error:", e)
        try:
            await bot.set_chat_menu_button(
                menu_button=MenuButtonWebApp(text="Аукцион", web_app=WebAppInfo(url=WEBAPP_URL))
            )
        except Exception as e:
            print("Menu button error:", e)


@app.on_event("shutdown")
async def on_shutdown():
    if bot:
        await bot.session.close()
