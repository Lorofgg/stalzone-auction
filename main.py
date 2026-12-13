import os
from typing import Any
from datetime import datetime, timezone, timedelta

from fastapi import FastAPI, Query, HTTPException, Request
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
import httpx
from dotenv import load_dotenv

from aiogram import Bot, Dispatcher, types
from aiogram.filters import CommandStart, Command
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

# Порядок и названия как в игровом аукционе (упрощённо)
CATEGORY_META = [
    {"id": "artefact", "name": "Артефакты", "icon": "◆"},
    {"id": "weapon", "name": "Оружие", "icon": "⚔"},
    {"id": "armor", "name": "Броня", "icon": "◼"},
    {"id": "attachment", "name": "Обвесы", "icon": "✚"},
    {"id": "containers", "name": "Контейнеры и рюкзаки", "icon": "▣"},
    {"id": "bullet", "name": "Патроны", "icon": "•"},
    {"id": "consumable", "name": "Расходники", "icon": "◇"},
    {"id": "resources", "name": "Ресурсы", "icon": "⬡"},
    {"id": "skins", "name": "Облики", "icon": "◐"},
    {"id": "device", "name": "Устройства", "icon": "⚡"},
    {"id": "other", "name": "Прочее", "icon": "…"},
]

ITEM_INDEX: list[dict] = []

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
            parts = [p for p in path.strip("/").split("/") if p]
            if parts and parts[0] == "items":
                parts = parts[1:]
            raw_top = parts[0] if parts else "other"
            category = "/".join(parts[:-1]) if len(parts) > 1 else raw_top
            path_l = path.lower()
            name_l = name_ru.lower()

            # Классификация ближе к игровому аукциону / SC CORE
            if raw_top == "artefact":
                top = "artefact"
            elif raw_top == "weapon":
                top = "weapon"
            elif raw_top == "armor":
                top = "armor"
            elif raw_top in ("attachment", "weapon_modules"):
                top = "attachment"
            elif raw_top == "bullet":
                top = "bullet"
            elif raw_top in ("containers", "backpacks"):
                top = "containers"
            elif raw_top in ("supply", "medicine", "grenade"):
                top = "consumable"
            elif raw_top == "device":
                top = "device"
            elif "skin" in path_l or "skins" in path_l or "краска" in name_l or "облик" in name_l:
                top = "skins"
            elif raw_top in ("other", "misc"):
                resource_kw = (
                    "камень", "гриб", "плесень", "корень", "руда", "лом",
                    "провод", "схем", "батаре", "топлив", "ткан", "хитин",
                    "шкур", "кост", "слиз", "пыльц", "споры", "жетон",
                    "талон", "маяч", "запис", "семеч", "кулек", "срачник",
                    "проволок", "процессор", "дрожж", "плазм", "сыворот",
                    "эссенц", "катализ", "рассол", "ромашк", "часть ",
                    "деталь", "ящик с ресурс",
                )
                skin_kw = ("краска", "камуфляж", "облик", "скин", "группы", "новогодн")
                if "skin" in path_l or "skins" in path_l:
                    top = "skins"
                elif any(k in name_l for k in skin_kw):
                    top = "skins"
                elif name_ru.startswith("«") and any(
                    k in name_l for k in ("групп", "хранитель", "танк", "разведчик", "идущий")
                ):
                    top = "skins"
                elif any(k in name_l for k in resource_kw):
                    top = "resources"
                elif name_ru.startswith("item.") or "brt." in name_l:
                    top = "resources"
                else:
                    top = "other"
            else:
                top = raw_top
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

    p = dict(params or {})
    # Без additional=true API почти всегда отдаёт additional: {}
    if "auction" in path and "additional" not in p:
        p["additional"] = "true"

    async with httpx.AsyncClient(timeout=25.0) as client:
        r = await client.get(url, params=p, headers=headers)
        if r.status_code != 200:
            raise HTTPException(status_code=r.status_code, detail=r.text[:400])
        return r.json()


def pack_item(it: dict) -> dict:
    return {
        "id": it["id"],
        "name": it["name"],
        "category": it.get("category") or "",
        "color": it.get("color") or "",
        "icon": it.get("icon") or "",
    }


def lot_unit_price(l: dict):
    """buyout часто 0 — тогда берём start/current."""
    for k in ("buyoutPrice", "currentPrice", "startPrice"):
        v = l.get(k)
        if isinstance(v, (int, float)) and v > 0:
            return v / (l.get("amount") or 1)
    return None


@app.get("/api/status")
async def status():
    return {
        "mode": MODE,
        "base_url": BASE_URL,
        "webapp_url": WEBAPP_URL or None,
        "has_client": bool(CLIENT_ID and CLIENT_SECRET),
        "items_loaded": len(ITEM_INDEX),
    }


@app.get("/api/categories")
async def list_categories():
    # Бартер/ресурсы не показываем в меню — мусор для перекупа
    HIDDEN = {"resources"}
    counts: dict[str, int] = {}
    for it in ITEM_INDEX:
        top = it.get("top") or "other"
        if top in HIDDEN:
            continue
        counts[top] = counts.get(top, 0) + 1
    out = []
    for meta in CATEGORY_META:
        if meta["id"] in HIDDEN:
            continue
        c = counts.get(meta["id"], 0)
        if c:
            out.append({**meta, "count": c})
    known = {m["id"] for m in CATEGORY_META}
    for top, c in sorted(counts.items()):
        if top not in known and top not in HIDDEN and c:
            out.append({"id": top, "name": top, "icon": "·", "count": c})
    return {"categories": out}


@app.get("/api/search")
async def search_items(
    q: str = Query(""),
    category: str = Query(""),
    limit: int = Query(80, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    q_raw = (q or "").strip()
    q_lower = q_raw.lower()
    cat = (category or "").strip().lower()

    pool = ITEM_INDEX
    if cat:
        pool = [it for it in ITEM_INDEX if (it.get("top") or "").lower() == cat]
    else:
        # по умолчанию без бартера/ресурсов
        pool = [it for it in ITEM_INDEX if (it.get("top") or "") != "resources"]

    if not q_lower:
        slice_ = pool[offset : offset + limit]
        return {
            "query": q_raw,
            "category": cat,
            "count": len(slice_),
            "total": len(pool),
            "results": [pack_item(it) for it in slice_],
        }

    results = []
    for it in pool:
        if it["id"].lower() == q_lower:
            results.append(pack_item(it))
            break
    for it in pool:
        if q_lower in it["name_l"]:
            if any(r["id"] == it["id"] for r in results):
                continue
            results.append(pack_item(it))
            if len(results) >= limit:
                break

    if not results and not cat and q_raw:
        results.append(
            {"id": q_raw, "name": q_raw, "category": "", "color": "", "icon": ""}
        )

    return {
        "query": q_raw,
        "category": cat,
        "count": len(results),
        "total": len(results),
        "results": results,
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


@app.get("/api/auction/{region}/{item_id}/chart")
async def get_chart(
    region: str,
    item_id: str,
    range: str = Query("week"),  # day | week | month
):
    """Агрегация истории продаж для графика."""
    days = {"day": 1, "week": 7, "month": 30}.get(range, 7)
    # тянем несколько страниц истории
    prices = []
    for page in range(5):
        data = await api_get(
            f"/{region}/auction/{item_id}/history",
            params={"limit": 200, "offset": page * 200},
        )
        batch = data.get("prices") or []
        if not batch:
            break
        prices.extend(batch)
        if len(batch) < 200:
            break

    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(days=days)
    points = []
    for p in prices:
        try:
            t = datetime.fromisoformat((p.get("time") or "").replace("Z", "+00:00"))
        except Exception:
            continue
        if t < cutoff:
            continue
        amount = p.get("amount") or 1
        price = p.get("price")
        if price is None:
            continue
        unit = price / amount
        points.append({"t": t.isoformat(), "price": round(unit)})

    points.sort(key=lambda x: x["t"])
    return {"range": range, "points": points, "count": len(points)}









# ---------- deals / feed (быстро, очередь, без buyout=0) ----------
_DEALS_CACHE: dict = {"ts": 0, "data": None, "region": ""}
_FEED_CACHE: dict = {"ts": 0, "region": "", "ending": [], "newest": [], "stacks": [], "liquid": []}


def _pick_sample(max_n: int = 14) -> list:
    """Популярные категории, равномерная выборка."""
    sample = []
    for cat, n in (
        ("artefact", 6),
        ("weapon", 3),
        ("armor", 2),
        ("attachment", 2),
        ("containers", 1),
    ):
        pool = [it for it in ITEM_INDEX if it.get("top") == cat]
        if not pool:
            continue
        step = max(1, len(pool) // n)
        sample.extend(pool[i * step] for i in range(min(n, len(pool))))
    # fallback: первые из индекса
    if len(sample) < 8:
        sample = ITEM_INDEX[:14]
    return sample[:max_n]


async def _fetch_lots_hist(region: str, it: dict):
    import asyncio
    try:
        lots_data, hist_data = await asyncio.wait_for(
            asyncio.gather(
                api_get(
                    f"/{region}/auction/{it['id']}/lots",
                    params={"limit": 15, "offset": 0, "sort": "buyout_price", "order": "asc"},
                ),
                api_get(
                    f"/{region}/auction/{it['id']}/history",
                    params={"limit": 30, "offset": 0},
                ),
            ),
            timeout=12.0,
        )
        return it, lots_data, hist_data
    except Exception:
        return it, None, None


@app.get("/api/deals")
async def get_deals(
    region: str = Query("RU"),
    limit: int = Query(20, ge=1, le=30),
):
    import asyncio, time

    now = time.time()
    if (
        _DEALS_CACHE["data"] is not None
        and _FEED_CACHE.get("region") == region
        and now - _DEALS_CACHE["ts"] < 40
        and _DEALS_CACHE.get("region") == region
    ):
        return {"region": region, "deals": (_DEALS_CACHE["data"] or [])[:limit], "fee": 0.05, "cached": True}

    FEE = 0.05
    sample = _pick_sample(12)
    deals = []
    # очередь по 3 — меньше таймаутов API
    for i in range(0, len(sample), 3):
        chunk = sample[i : i + 3]
        results = await asyncio.gather(*[_fetch_lots_hist(region, it) for it in chunk])
        for it, lots_data, hist_data in results:
            if not lots_data or not hist_data:
                continue
            lots = lots_data.get("lots") or []
            hist = hist_data.get("prices") or []
            units = [lot_unit_price(l) for l in lots]
            units = [u for u in units if u]
            if not units:
                continue
            min_lot = min(units)
            hist_units = sorted(
                (h["price"] / (h.get("amount") or 1))
                for h in hist
                if h.get("price") and h["price"] > 0
            )
            if len(hist_units) < 2:
                continue
            lo = max(0, len(hist_units) // 10)
            hi = max(lo + 1, len(hist_units) - lo)
            core = hist_units[lo:hi] or hist_units
            med = core[len(core) // 2]
            if med <= 0:
                continue
            # показываем даже небольшую скидку / или просто дешёвые к медиане
            sell_net = med * (1 - FEE)
            profit = sell_net - min_lot
            pct = (profit / min_lot * 100) if min_lot else 0
            if min_lot >= med:
                # не «выгода», но можно показать как 0 — пропускаем
                continue
            if pct < 2:
                continue
            deals.append(
                {
                    "item": pack_item(it),
                    "min_price": round(min_lot),
                    "median": round(med),
                    "profit": round(max(profit, 0)),
                    "discount": round(pct, 1),
                    "lots": lots_data.get("total") or len(lots),
                    "sold_day": round(len(hist_units) / 2.0, 1),
                }
            )
    deals.sort(key=lambda d: d["discount"], reverse=True)
    _DEALS_CACHE["ts"] = time.time()
    _DEALS_CACHE["data"] = deals
    _DEALS_CACHE["region"] = region
    return {"region": region, "deals": deals[:limit], "fee": FEE, "cached": False}


@app.get("/api/feed")
async def market_feed(region: str = Query("RU")):
    import asyncio, time
    from datetime import datetime, timezone

    now = time.time()
    if (
        _FEED_CACHE["ending"]
        and _FEED_CACHE.get("region") == region
        and now - _FEED_CACHE["ts"] < 40
    ):
        return {
            "region": region,
            "cached": True,
            "ending": _FEED_CACHE["ending"],
            "newest": _FEED_CACHE["newest"],
            "stacks": _FEED_CACHE["stacks"],
            "liquid": _FEED_CACHE["liquid"],
            "items_total": len(ITEM_INDEX),
        }

    sample = _pick_sample(12)
    ending, newest, stacks, liquid = [], [], [], []

    def parse_t(s):
        if not s:
            return 0.0
        try:
            return datetime.fromisoformat(str(s).replace("Z", "+00:00")).timestamp()
        except Exception:
            return 0.0

    now_ts = datetime.now(timezone.utc).timestamp()

    for i in range(0, len(sample), 3):
        chunk = sample[i : i + 3]

        async def only_lots(it):
            try:
                data = await asyncio.wait_for(
                    api_get(
                        f"/{region}/auction/{it['id']}/lots",
                        params={"limit": 12, "offset": 0, "sort": "buyout_price", "order": "asc"},
                    ),
                    timeout=12.0,
                )
                return it, data
            except Exception:
                return it, None

        results = await asyncio.gather(*[only_lots(it) for it in chunk])
        for it, data in results:
            if not data:
                continue
            lots = data.get("lots") or []
            total = data.get("total") or len(lots)
            packed = pack_item(it)
            if total >= 3:
                liquid.append({"item": packed, "lots": total})
            for l in lots:
                unit = lot_unit_price(l)
                if not unit:
                    continue
                amount = l.get("amount") or 1
                price = unit * amount
                row = {
                    "item": packed,
                    "price": round(price),
                    "unit": round(unit),
                    "amount": amount,
                    "endTime": l.get("endTime"),
                    "startTime": l.get("startTime"),
                    "total_lots": total,
                }
                ending.append(row)
                newest.append(row)
                if amount > 1:
                    stacks.append(row)

    ending = [r for r in ending if parse_t(r.get("endTime")) > now_ts]
    ending.sort(key=lambda r: parse_t(r.get("endTime")))
    newest.sort(key=lambda r: parse_t(r.get("startTime")), reverse=True)
    stacks.sort(key=lambda r: r["unit"])
    liquid.sort(key=lambda x: x["lots"], reverse=True)

    _FEED_CACHE.update(
        {
            "ts": time.time(),
            "region": region,
            "ending": ending[:25],
            "newest": newest[:25],
            "stacks": stacks[:20],
            "liquid": liquid[:15],
        }
    )
    return {
        "region": region,
        "cached": False,
        "ending": _FEED_CACHE["ending"],
        "newest": _FEED_CACHE["newest"],
        "stacks": _FEED_CACHE["stacks"],
        "liquid": _FEED_CACHE["liquid"],
        "items_total": len(ITEM_INDEX),
    }


# --- Telegram alerts ---
_ALERT_SUBS: dict = {}


@app.post("/api/alerts/register")
async def alerts_register(payload: dict):
    chat_id = payload.get("chat_id")
    if not chat_id:
        raise HTTPException(400, "chat_id required")
    min_pct = float(payload.get("min_pct") or 10)
    on = bool(payload.get("on", True))
    _ALERT_SUBS[int(chat_id)] = {"min_pct": min_pct, "on": on}
    return {"ok": True, "chat_id": int(chat_id), "min_pct": min_pct, "on": on}


@app.get("/api/alerts/status")
async def alerts_status(chat_id: int = Query(...)):
    sub = _ALERT_SUBS.get(int(chat_id))
    if not sub:
        return {"on": False, "min_pct": 10, "registered": False}
    return {"on": sub["on"], "min_pct": sub["min_pct"], "registered": True}


async def _notify_deals_loop():
    import asyncio
    while True:
        try:
            await asyncio.sleep(120)
            if not bot or not _ALERT_SUBS:
                continue
            try:
                deals_resp = await get_deals(region="RU", limit=15)
            except Exception:
                continue
            deals = deals_resp.get("deals") or []
            for chat_id, sub in list(_ALERT_SUBS.items()):
                if not sub.get("on"):
                    continue
                min_pct = sub.get("min_pct") or 10
                hits = [d for d in deals if d.get("discount", 0) >= min_pct][:5]
                if not hits:
                    continue
                lines = ["<b>Выгодные лоты</b> (≥{:.0f}%)".format(min_pct)]
                for d in hits:
                    name = (d.get("item") or {}).get("name") or "?"
                    lines.append(
                        "• {name}: лот {lot} · +{pct}%".format(
                            name=name, lot=d.get("min_price"), pct=d.get("discount")
                        )
                    )
                try:
                    await bot.send_message(chat_id, "\n".join(lines))
                except Exception as e:
                    print("notify error", chat_id, e)
        except Exception as e:
            print("notify loop", e)



bot = None
dp = None

if BOT_TOKEN:
    bot = Bot(token=BOT_TOKEN, default=DefaultBotProperties(parse_mode=ParseMode.HTML))
    dp = Dispatcher()

    @dp.message(CommandStart())
    async def cmd_start(message: types.Message):
        _ALERT_SUBS[message.chat.id] = {"min_pct": 10.0, "on": True}
        if not WEBAPP_URL:
            await message.answer(
                "Подписка на алерты включена (от 10%).\n"
                "WEBAPP_URL ещё не задан — приложение откроется после настройки."
            )
            return
        kb = InlineKeyboardMarkup(
            inline_keyboard=[
                [
                    InlineKeyboardButton(
                        text="Открыть",
                        web_app=WebAppInfo(url=WEBAPP_URL),
                    )
                ]
            ]
        )
        await message.answer(
            "STALZONE Аукцион\n"
            "Алерты в этот чат: <b>вкл</b> (от 10% прибыли).\n"
            "Команды: /alert_on · /alert_off · /alert_min 15",
            reply_markup=kb,
        )

    @dp.message(Command("alert_on"))
    async def alert_on(message: types.Message):
        sub = _ALERT_SUBS.get(message.chat.id) or {"min_pct": 10.0}
        sub["on"] = True
        _ALERT_SUBS[message.chat.id] = sub
        await message.answer("Алерты включены (от {:.0f}%).".format(sub["min_pct"]))

    @dp.message(Command("alert_off"))
    async def alert_off(message: types.Message):
        sub = _ALERT_SUBS.get(message.chat.id) or {"min_pct": 10.0}
        sub["on"] = False
        _ALERT_SUBS[message.chat.id] = sub
        await message.answer("Алерты выключены.")

    @dp.message(Command("alert_min"))
    async def alert_min(message: types.Message):
        parts = (message.text or "").split()
        try:
            val = float(parts[1]) if len(parts) > 1 else 10.0
        except Exception:
            await message.answer("Пример: /alert_min 12")
            return
        sub = _ALERT_SUBS.get(message.chat.id) or {"on": True}
        sub["min_pct"] = val
        sub["on"] = True
        _ALERT_SUBS[message.chat.id] = sub
        await message.answer("Минимум прибыли для алерта: {:.0f}%.".format(val))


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
    import asyncio
    await load_item_index()
    asyncio.create_task(_notify_deals_loop())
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
