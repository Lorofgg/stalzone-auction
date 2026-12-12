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

CLIENT_ID = os.getenv("CLIENT_ID", "").strip()
CLIENT_SECRET = os.getenv("CLIENT_SECRET", "").strip()
BOT_TOKEN = os.getenv("BOT_TOKEN")
WEBAPP_URL = os.getenv("WEBAPP_URL", "")

# .net — актуальный хост (на .com Cloudflare часто кэширует без query)
if CLIENT_ID and CLIENT_SECRET:
    BASE_URL = os.getenv("PROD_BASE", "https://eapi.stalzone.net")
    MODE = "production"
else:
    BASE_URL = os.getenv("DEMO_BASE", "https://dapi.stalzone.net")
    MODE = "demo"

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

LISTING_URL = os.getenv(
    "LISTING_URL",
    "https://raw.githubusercontent.com/EXBO-Studio/stalzone-database/main/ru/listing.json",
)

# name_lower -> list of {id, name, category, color}
ITEM_INDEX: list[dict] = []

CATEGORY_META = [
    {"id": "artefact", "name": "Артефакты", "icon": "◆"},
    {"id": "weapon", "name": "Оружие", "icon": "⚔"},
    {"id": "armor", "name": "Броня", "icon": "◼"},
    {"id": "attachment", "name": "Обвесы", "icon": "✚"},
    {"id": "bullet", "name": "Патроны", "icon": "•"},
    {"id": "grenade", "name": "Гранаты", "icon": "◎"},
    {"id": "supply", "name": "Снаряжение", "icon": "◇"},
    {"id": "medicine", "name": "Медицина", "icon": "+"},
    {"id": "containers", "name": "Контейнеры", "icon": "▣"},
    {"id": "backpacks", "name": "Рюкзаки", "icon": "▢"},
    {"id": "device", "name": "Устройства", "icon": "⚡"},
    {"id": "other", "name": "Прочее", "icon": "…"},
    {"id": "misc", "name": "Разное", "icon": "·"},
]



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


async def load_item_index() -> None:
    global ITEM_INDEX
    try:
        async with httpx.AsyncClient(timeout=60.0) as client:
            r = await client.get(LISTING_URL)
            r.raise_for_status()
            data = r.json()
        items = []
        for it in data:
            path = it.get("data") or ""
            item_id = path.split("/")[-1].replace(".json", "")
            if not item_id:
                continue
            lines = ((it.get("name") or {}).get("lines") or {})
            name_ru = lines.get("ru") or lines.get("en") or item_id
            # category from path: /items/artefact/biochemical/zyv9.json
            parts = [p for p in path.strip("/").split("/") if p]
            # items/weapon/pistol/id.json -> top=weapon, category=weapon/pistol
            if parts and parts[0] == "items":
                parts = parts[1:]
            top = parts[0] if parts else ""
            category = "/".join(parts[:-1]) if len(parts) > 1 else top
            items.append(
                {
                    "id": item_id,
                    "name": name_ru,
                    "name_l": name_ru.lower(),
                    "category": category,
                    "top": top,
                    "color": it.get("color") or "",
                    "icon": it.get("icon") or "",
                }
            )
        ITEM_INDEX = items
        print(f"Item index loaded: {len(ITEM_INDEX)}")
    except Exception as e:
        print("Failed to load item index:", e)
        ITEM_INDEX = []


async def api_get(path: str, params: dict = None) -> Any:
    url = f"{BASE_URL.rstrip('/')}/{path.lstrip('/')}"
    headers = {}
    if CLIENT_ID and CLIENT_SECRET:
        headers["Client-Id"] = CLIENT_ID
        headers["Client-Secret"] = CLIENT_SECRET
    else:
        headers["Authorization"] = f"Bearer {DEMO_JWT}"

    async with httpx.AsyncClient(timeout=25.0) as client:
        r = await client.get(url, params=params or {}, headers=headers)
        if r.status_code != 200:
            raise HTTPException(status_code=r.status_code, detail=r.text[:400])
        return r.json()


@app.get("/api/status")
async def status():
    return {
        "mode": MODE,
        "base_url": BASE_URL,
        "webapp_url": WEBAPP_URL or None,
        "has_client": bool(CLIENT_ID and CLIENT_SECRET),
        "items_loaded": len(ITEM_INDEX),
    }


@app.get("/api/auction/{region}/{item_id}/lots")
async def get_lots(
    region: str,
    item_id: str,
    limit: int = Query(100, ge=1, le=200),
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
    limit: int = Query(100, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    return await api_get(
        f"/{region}/auction/{item_id}/history",
        params={"limit": limit, "offset": offset},
    )




@app.get("/api/categories")
async def list_categories():
    counts = {}
    for it in ITEM_INDEX:
        top = it.get("top") or "other"
        counts[top] = counts.get(top, 0) + 1
    out = []
    for meta in CATEGORY_META:
        c = counts.get(meta["id"], 0)
        if c:
            out.append({**meta, "count": c})
    # any unknown tops
    known = {m["id"] for m in CATEGORY_META}
    for top, c in sorted(counts.items()):
        if top not in known and c:
            out.append({"id": top, "name": top, "icon": "·", "count": c})
    return {"categories": out}


@app.get("/api/search")
async def search_items(q: str = Query(..., min_length=1), limit: int = Query(100, ge=1, le=200)):
    q_raw = (q or "").strip()
    q_lower = q_raw.lower()
    cat = (category or "").strip().lower()
    results = []

    pool = ITEM_INDEX
    if cat:
        pool = [it for it in ITEM_INDEX if (it.get("top") or "").lower() == cat]


    # точное совпадение id
    for it in pool:
        if it["id"].lower() == q_lower:
            results.append(
                {
                    "id": it["id"],
                    "name": it["name"],
                    "category": it["category"],
                    "color": it["color"],
                    "icon": it.get("icon") or "",
                }
            )
            break

    # если пустой q и есть category — просто список категории
    if not q_lower and cat:
        for it in pool[:limit]:
            results.append(
                {
                    "id": it["id"],
                    "name": it["name"],
                    "category": it["category"],
                    "color": it["color"],
                    "icon": it.get("icon") or "",
                }
            )
        return {"query": q, "category": cat, "count": len(results), "results": results}

    # поиск по названию
    for it in pool:
        if q_lower in it["name_l"]:
            if any(r["id"] == it["id"] for r in results):
                continue
            results.append(
                {
                    "id": it["id"],
                    "name": it["name"],
                    "category": it["category"],
                    "color": it["color"],
                    "icon": it.get("icon") or "",
                }
            )
            if len(results) >= limit:
                break

    # fallback: сам запрос как id
    if not results:
        results.append({"id": q_raw, "name": q_raw, "category": "", "color": ""})

    return {"query": q, "count": len(results), "results": results}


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
        await message.answer("Аукцион <b>STALZONE</b>", reply_markup=kb)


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
    await load_item_index()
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
