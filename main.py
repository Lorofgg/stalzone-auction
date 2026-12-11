import os
from typing import Any

from fastapi import FastAPI, Query, HTTPException, Request
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
import httpx
from dotenv import load_dotenv

from aiogram import Bot, Dispatcher, types
from aiogram.filters import CommandStart
from aiogram.types import (
    MenuButtonWebApp,
    WebAppInfo,
    InlineKeyboardMarkup,
    InlineKeyboardButton,
    Update,
)
from aiogram.client.default import DefaultBotProperties
from aiogram.enums import ParseMode

load_dotenv()

USE_PRODUCTION = os.getenv("USE_PRODUCTION", "false").lower() == "true"
BASE_URL = (
    os.getenv("PROD_BASE", "https://eapi.stalzone.com")
    if USE_PRODUCTION
    else os.getenv("DEMO_BASE", "https://dapi.stalzone.com")
)
BOT_TOKEN = os.getenv("BOT_TOKEN")
WEBAPP_URL = os.getenv("WEBAPP_URL", "")

# Публичный demo App Access Token (официальная дока STALZONE)
DEMO_JWT = (
    "eyJ0eXAiOiJKV1QiLCJhbGciOiJSUzI1NiJ9."
    "eyJhdWQiOiIxIiwibmJmIjoxNjczNzk3ODM4LCJleHAiOjQ4MjczOTc4MzgsImlhdCI6MTY3Mzc5NzgzOCwianRpIjoi"
    "YXhwbzAzenJwZWxkMHY5dDgzdzc1N2x6ajl1MmdyeHVodXVlb2xsZ3M2dml1YjVva3NwZTJ3eGFrdjJ1eWZxaDU5"
    "ZDE2ZTNlN2FqdW16Z3gifQ.ZNSsvwAX72xT5BzLqqYABuH2FGbOlfiXMK5aYO1H5llG51ZjcPvOYBDRR4HUoPZV"
    "LFY8jyFUsEXNM7SYz8qL9ePmLjJl6pib8FEtqVPmf9ldXvKkbaaaSp4KkJzsIEMY_Z5PejB2Vr-q-cL13KPgnLG"
    "UaSW-2X_sHPN7VZJNMjRgjw4mPiRZTe4CEpQq0BEcPrG6OLtU5qlZ6mLDJBjN2xtK0DI6xgmYriw_5qW1mj1nqF"
    "_ewtUiQ1KTVhDgXnaNUdkGsggAGqyicTei0td6DTKtnl3noD5VkipWn_CwSqb2Mhm16I9BPfX_d5ARzWrnrwPRU"
    "f6PA_7LipNU6KkkW0mhZfmwEPTm_sXPus0mHPENoVZArdFT3L5sOYBcpqwvVIEtxRUTdcsKp-y-gSzao5muoyPV"
    "oCc2LEeHEWx0cIi9spsZ46SPRQpN4baVFp7y5rp5pjRsBKHQYUJ0lTmh1_vyfzOzbtNN2v6W_5w9JTLrN1U6fhm"
    "ifvKHppFSEqD6DameL1TC59kpIdufRkEU9HE4O-ErEf1GuJFRx-Dew6XDvb_ExhvEqcw31yNvKzpVqLYJfLazqn"
    "6tUbVuAiPwpy6rP9tYO2taT1vj5TGn_vxwDu9zoLWe796tFMPS-kmbCglxB5C9L4EbpfWNbWxYjUkTvjT2Ml9On"
    "rB0UbYo1jI"
)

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

    client_id = os.getenv("CLIENT_ID")
    client_secret = os.getenv("CLIENT_SECRET")

    if client_id and client_secret:
        headers["Client-Id"] = client_id
        headers["Client-Secret"] = client_secret
    else:
        token = os.getenv("DEMO_TOKEN") or os.getenv("APP_TOKEN") or DEMO_JWT
        headers["Authorization"] = f"Bearer {token}"

    async with httpx.AsyncClient(timeout=20.0) as client:
        r = await client.get(url, params=params or {}, headers=headers)
        if r.status_code != 200:
            raise HTTPException(status_code=r.status_code, detail=r.text[:300])
        return r.json()


@app.get("/api/status")
async def status():
    return {
        "mode": "production" if USE_PRODUCTION else "demo",
        "base_url": BASE_URL,
        "webapp_url": WEBAPP_URL or None,
        "has_client": bool(os.getenv("CLIENT_ID") and os.getenv("CLIENT_SECRET")),
        "has_token": True,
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
        kb = InlineKeyboardMarkup(
            inline_keyboard=[
                [
                    InlineKeyboardButton(
                        text="Открыть аукцион",
                        web_app=WebAppInfo(url=WEBAPP_URL),
                    )
                ]
            ]
        )
        await message.answer(
            "Прототип аукциона <b>STALZONE</b>",
            reply_markup=kb,
        )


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
                menu_button=MenuButtonWebApp(
                    text="Аукцион",
                    web_app=WebAppInfo(url=WEBAPP_URL),
                )
            )
        except Exception as e:
            print("Menu button error:", e)


@app.on_event("shutdown")
async def on_shutdown():
    if bot:
        await bot.session.close()
