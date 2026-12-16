import json
from pathlib import Path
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
    LabeledPrice,
    PreCheckoutQuery,
    Message,
)
from aiogram.client.default import DefaultBotProperties
from aiogram.enums import ParseMode

load_dotenv()

# ---------- persistent storage (Render: mount disk, DATA_DIR=/var/data) ----------
DATA_DIR = Path(os.getenv("DATA_DIR") or (Path(__file__).resolve().parent / "data"))
try:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
except Exception as e:
    print("DATA_DIR mkdir", e)

def _data_path(name: str) -> Path:
    return DATA_DIR / name

SUBS_FILE = str(_data_path("subs.json"))
ADMINS_FILE = str(_data_path("admins.json"))
USER_DATA_FILE = str(_data_path("user_data.json"))
TRUST_PATH = _data_path("trust.json")
_ADMIN_IDS_CACHE: set | None = None
_SUBS_CACHE: dict | None = None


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

BARTER_URL = os.getenv(
    "BARTER_URL",
    "https://raw.githubusercontent.com/EXBO-Studio/stalcraft-database/main/ru/barter_recipes.json",
)
HIDEOUT_URL = os.getenv(
    "HIDEOUT_URL",
    "https://raw.githubusercontent.com/EXBO-Studio/stalcraft-database/main/ru/hideout_recipes.json",
)
LISTING_URL = os.getenv(
    "LISTING_URL",
    "https://raw.githubusercontent.com/EXBO-Studio/stalzone-database/main/ru/listing.json",
)

# Порядок и названия как в игровом аукционе (упрощённо)

# Подкатегории = подпапки в базе EXBO (как в игре)
SUBCATEGORY_NAME = {
    # weapon
    "assault_rifle": "Штурмовые винтовки",
    "submachine_gun": "Пистолеты-пулемёты",
    "machine_gun": "Пулемёты",
    "sniper_rifle": "Снайперские винтовки",
    "shotgun_rifle": "Дробовики",
    "pistol": "Пистолеты",
    "heavy": "Тяжёлое оружие",
    "melee": "Холодное оружие",
    # armor
    "clothes": "Одежда",
    "combat": "Боевые",
    "combined": "Комбинированные",
    "scientist": "Научные",
    "device": "Устройства брони",
    # artefact
    "electrophysical": "Электрофизические",
    "thermal": "Термальные",
    "gravity": "Гравитационные",
    "biochemical": "Биохимические",
    "other_arts": "Прочие",
    # attachment
    "barrel": "Стволы",
    "collimator_sights": "Прицелы",
    "mag": "Магазины",
    "forend": "Цевья",
    "handgrips": "Рукояти",
    "pistol_handle": "Пистолетные рукояти",
    "accessory": "Аксессуары",
    "other": "Прочее",
    # supply
    "food": "Еда",
    "drink": "Напитки",
    "medicine": "Медицина",
    # weapon_modules
    "weapon_module": "Модуль",
    "weapon_module_core": "Ядро модуля",
    "weapon_module_remover": "Снятие модуля",
    # other
    "skins": "Облики",
    "armor_motif": "Мотивы брони",
    "useful": "Полезное",
}

CATEGORY_META = [
    {"id": "artefact", "name": "Артефакты", "icon": "◆"},
    {"id": "weapon", "name": "Оружие", "icon": "⚔"},
    {"id": "armor", "name": "Броня", "icon": "◼"},
    {"id": "attachment", "name": "Обвесы", "icon": "✚"},
    {"id": "weapon_modules", "name": "Оружейные модули", "icon": "⚙"},
    {"id": "bullet", "name": "Патроны", "icon": "•"},
    {"id": "supply", "name": "Снаряжение", "icon": "◇"},
    {"id": "medicine", "name": "Медикаменты", "icon": "+"},
    {"id": "grenade", "name": "Гранаты", "icon": "◉"},
    {"id": "containers", "name": "Контейнеры", "icon": "▣"},
    {"id": "backpacks", "name": "Рюкзаки", "icon": "▢"},
    {"id": "device", "name": "Устройства", "icon": "⚡"},
    {"id": "misc", "name": "Разное", "icon": "⬡"},
    {"id": "other", "name": "Прочее", "icon": "…"},
]

ITEM_INDEX: list[dict] = []
CRAFT_BY_RESULT: dict = {}  # item_id -> list of recipes
ITEM_BY_ID: dict = {}


# Предметы, которых нет в listing.json EXBO, но они торгуются на аукционе
EXTRA_AUCTION_ITEMS = [
    {
        "id": "rdt1m5ve",
        "name": "Протоартефакт",
        "name_l": "протоартефакт",
        "category": "other/useful",
        "top": "other",
        "sub": "useful",
        "color": "DEFAULT",
        "icon": "",
    },
    {
        "id": "nb0OaSNs",
        "name": "Протоартефакт стазиса",
        "name_l": "протоартефакт стазиса",
        "category": "other/useful",
        "top": "other",
        "sub": "useful",
        "color": "DEFAULT",
        "icon": "",
    },
    {
        "id": "vKJbSN93",
        "name": "Протоартефакт зажигалки/мороза",
        "name_l": "протоартефакт зажигалки/мороза",
        "category": "other/useful",
        "top": "other",
        "sub": "useful",
        "color": "DEFAULT",
        "icon": "",
    },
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



async def load_craft_recipes() -> None:
    """Загрузка бартера и крафта укрытия."""
    global CRAFT_BY_RESULT
    CRAFT_BY_RESULT = {}
    try:
        async with httpx.AsyncClient(timeout=60.0) as client:
            br, hr = await client.get(BARTER_URL), await client.get(HIDEOUT_URL)
            br.raise_for_status()
            hr.raise_for_status()
            barter = br.json()
            hideout = hr.json()
    except Exception as e:
        print("craft recipes load fail", e)
        return

    def add_recipe(rid: str, rec: dict):
        CRAFT_BY_RESULT.setdefault(rid, []).append(rec)

    # Hideout / workbench
    for r in (hideout.get("recipes") or []):
        results = r.get("result") or []
        if not results:
            continue
        ingredients = [
            {"id": x.get("item"), "amount": int(x.get("amount") or 1)}
            for x in (r.get("ingredients") or [])
            if x.get("item")
        ]
        cat = ((r.get("category") or {}).get("lines") or {}).get("ru") or ""
        sub = ((r.get("subcategory") or {}).get("lines") or {}).get("ru") or ""
        for res in results:
            rid = res.get("item")
            if not rid:
                continue
            add_recipe(
                rid,
                {
                    "type": "hideout",
                    "bench": r.get("bench") or "workbench",
                    "category": cat,
                    "subcategory": sub,
                    "energy": r.get("energy") or 0,
                    "result_amount": int(res.get("amount") or 1),
                    "ingredients": ingredients,
                },
            )

    # Settlement barter
    for settlement in barter if isinstance(barter, list) else []:
        st_name = ((settlement.get("settlementTitle") or {}).get("lines") or {}).get("ru") or "Бартер"
        for r in settlement.get("recipes") or []:
            rid = r.get("item")
            if not rid:
                continue
            for offer in r.get("offers") or []:
                ingredients = [
                    {"id": x.get("item"), "amount": int(x.get("amount") or 1)}
                    for x in (offer.get("requiredItems") or [])
                    if x.get("item")
                ]
                money = int(offer.get("cost") or 0) if offer.get("currency") == "money" else 0
                add_recipe(
                    rid,
                    {
                        "type": "barter",
                        "bench": st_name,
                        "category": "Бартер",
                        "subcategory": st_name,
                        "energy": 0,
                        "money_cost": money,
                        "result_amount": 1,
                        "ingredients": ingredients,
                        "settlement_level": r.get("settlementRequiredLevel"),
                    },
                )

    print(f"Craft recipes: {sum(len(v) for v in CRAFT_BY_RESULT.values())} for {len(CRAFT_BY_RESULT)} items")


async def load_item_index() -> None:
    """Индекс только предметов, которыми реально торгуют на аукционе."""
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
            name_l = name_ru.lower()
            path_l = path.lower()
            color = (it.get("color") or "").upper()

            parts = [p for p in path.strip("/").split("/") if p]
            if parts and parts[0] == "items":
                parts = parts[1:]
            raw_top = parts[0] if parts else "other"
            category = "/".join(parts[:-1]) if len(parts) > 1 else raw_top

            # только игровые папки EXBO; без выдуманных категорий
            if color in ("QUEST_ITEM", "QUEST"):
                continue
            if name_ru.startswith(("item.", "brt.", "quest.")):
                continue
            if "/skins/" in path_l or "skin/" in path_l:
                continue
            if name_l.startswith("краска «") or "камуфляж" in name_l:
                continue
            if any(x in name_l for x in ("тестовый ", "debug", "gm item", "не использовать")):
                continue
            # косметические титулы
            if name_ru.startswith("«") and any(k in name_l for k in (
                "групп", "арена", "страж", "хранитель", "танк", "разведчик",
                "идущий", "любимчик", "дрессировщик", "подрывник", "сезон",
                "отступник", "хозяин", "укротитель", "боевой зверь", "пророк",
            )):
                continue

            # top = как в базе игры (папка items/<top>/...)
            allowed = {
                "artefact", "weapon", "armor", "attachment", "weapon_modules",
                "bullet", "supply", "medicine", "grenade", "containers",
                "backpacks", "device", "misc", "other",
            }
            top = raw_top if raw_top in allowed else "other"
            item_sub = ""
            if len(parts) >= 3:
                item_sub = parts[1]
            elif len(parts) == 2 and not str(parts[1]).endswith(".json"):
                item_sub = parts[1]

            items.append(
                {
                    "id": item_id,
                    "name": name_ru,
                    "name_l": name_l,
                    "category": category,
                    "top": top,
                    "sub": item_sub,
                    "color": it.get("color") or "",
                    "icon": it.get("icon") or "",
                }
            )

        # дедуп по id
        seen = set()
        uniq = []
        for it in items:
            if it["id"] in seen:
                continue
            seen.add(it["id"])
            uniq.append(it)
        # предметы вне listing.json (протоартефакт и т.п.)
        for it in EXTRA_AUCTION_ITEMS:
            if it["id"] not in seen:
                seen.add(it["id"])
                uniq.append(dict(it))
        ITEM_INDEX = uniq
        global ITEM_BY_ID
        ITEM_BY_ID = {it["id"]: it for it in ITEM_INDEX}
        print(f"Item index loaded: {len(ITEM_INDEX)} (auctionable, +extra)")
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
        "sub": it.get("sub") or "",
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
async def categories():
    counts: dict = {}
    subs: dict = {}
    for it in ITEM_INDEX:
        t = it.get("top") or "other"
        counts[t] = counts.get(t, 0) + 1
        s = it.get("sub") or ""
        if s:
            subs.setdefault(t, {})
            subs[t][s] = subs[t].get(s, 0) + 1
    out = []
    for meta in CATEGORY_META:
        cid = meta["id"]
        sub_list = []
        for sid, cnt in sorted((subs.get(cid) or {}).items(), key=lambda x: (-x[1], x[0])):
            sub_list.append({
                "id": sid,
                "name": SUBCATEGORY_NAME.get(sid, sid),
                "count": cnt,
            })
        out.append({
            "id": cid,
            "name": meta["name"],
            "icon": meta.get("icon") or "",
            "count": counts.get(cid, 0),
            "subs": sub_list,
        })
    # extras not in meta
    known = {m["id"] for m in CATEGORY_META}
    for cid, cnt in counts.items():
        if cid not in known:
            sub_list = []
            for sid, c in sorted((subs.get(cid) or {}).items(), key=lambda x: (-x[1], x[0])):
                sub_list.append({"id": sid, "name": SUBCATEGORY_NAME.get(sid, sid), "count": c})
            out.append({"id": cid, "name": cid, "icon": "…", "count": cnt, "subs": sub_list})
    return {"categories": out}



@app.get("/api/search")
async def search_items(
    q: str = Query(""),
    category: str = Query(""),
    sub: str = Query(""),
    limit: int = Query(80, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    q_raw = (q or "").strip()
    q_lower = q_raw.lower()
    cat = (category or "").strip().lower()

    pool = ITEM_INDEX
    if cat:
        pool = [it for it in ITEM_INDEX if (it.get("top") or "").lower() == cat]
    sub = (sub or "").strip().lower()
    if sub:
        pool = [it for it in pool if (it.get("sub") or "").lower() == sub]
    # При текстовом поиске — ВСЕ предметы (плазма, протоарты, бартер)
    # Без запроса и без категории — тоже полный индекс (ресурсы снова видны)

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
    # точное / подстрока в названии
    for it in pool:
        if q_lower in it["name_l"]:
            if any(r["id"] == it["id"] for r in results):
                continue
            results.append(pack_item(it))
            if len(results) >= limit:
                break
    # если мало — ещё по category path (proto, plasma и т.п.)
    if len(results) < limit:
        for it in pool:
            catp = (it.get("category") or "").lower()
            if q_lower in catp or q_lower in it["id"].lower():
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










# ---------- deals / feed ----------
_DEALS_CACHE: dict = {"ts": 0, "data": None, "region": ""}
_FEED_CACHE: dict = {"ts": 0, "region": "", "ending": [], "newest": [], "stacks": [], "liquid": []}

QLT_NAME = {
    0: "Обычный",
    1: "Необычный",
    2: "Особый",
    3: "Редкий",
    4: "Исключительный",
    5: "Легендарный",
}


def _pick_sample(max_n: int = 16) -> list:
    sample = []
    for cat, n in (
        ("artefact", 5),
        ("weapon", 2),
        ("armor", 2),
        ("attachment", 1),
        ("containers", 1),
        ("bullet", 3),
        ("supply", 2),
    ):
        pool = [it for it in ITEM_INDEX if it.get("top") == cat]
        if not pool:
            continue
        step = max(1, len(pool) // n)
        sample.extend(pool[i * step] for i in range(min(n, len(pool))))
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
                    params={"limit": 40, "offset": 0, "sort": "buyout_price", "order": "asc"},
                ),
                api_get(
                    f"/{region}/auction/{it['id']}/history",
                    params={"limit": 40, "offset": 0},
                ),
            ),
            timeout=14.0,
        )
        return it, lots_data, hist_data
    except Exception:
        return it, None, None


def _ptn(obj: dict):
    a = obj.get("additional") or {}
    if a.get("ptn") is None:
        return None
    try:
        return int(a["ptn"])
    except Exception:
        return None


def _qlt(obj: dict):
    a = obj.get("additional") or {}
    if a.get("qlt") is None:
        return None
    try:
        return int(a["qlt"])
    except Exception:
        return None


@app.get("/api/deals")
async def get_deals(
    region: str = Query("RU"),
    limit: int = Query(25, ge=1, le=40),
    user_id: int | None = Query(None),
):
    """Выгода только внутри одной редкости (qlt). Premium-only."""
    import asyncio, time

    if user_id is not None and not has_premium(user_id):
        return {"region": region, "deals": [], "fee": 0.05, "cached": False, "premium_required": True}

    now = time.time()
    if (
        _DEALS_CACHE["data"] is not None
        and _DEALS_CACHE.get("region") == region
        and now - _DEALS_CACHE["ts"] < 40
    ):
        return {"region": region, "deals": (_DEALS_CACHE["data"] or [])[:limit], "fee": 0.05, "cached": True}

    FEE = 0.05
    sample = _pick_sample(8)
    deals = []

    for i in range(0, len(sample), 3):
        chunk = sample[i : i + 3]
        results = await asyncio.gather(*[_fetch_lots_hist(region, it) for it in chunk])
        for it, lots_data, hist_data in results:
            if not lots_data or not hist_data:
                continue
            lots = lots_data.get("lots") or []
            hist = hist_data.get("prices") or []

            # group by rarity (qlt) + upgrade (ptn)
            def _gk(obj):
                q = _qlt(obj)
                p = _ptn(obj)
                return (q if q is not None else -1, p if p is not None else -1)

            hist_by: dict = {}
            for h in hist:
                if not h.get("price") or h["price"] <= 0:
                    continue
                hist_by.setdefault(_gk(h), []).append(h["price"] / (h.get("amount") or 1))

            lots_by: dict = {}
            for l in lots:
                u = lot_unit_price(l)
                if not u:
                    continue
                lots_by.setdefault(_gk(l), []).append(u)

            for key, units in lots_by.items():
                hunits = hist_by.get(key) or []
                if len(hunits) < 2:
                    continue
                hunits = sorted(hunits)
                lo = max(0, len(hunits) // 10)
                hi = max(lo + 1, len(hunits) - lo)
                core = hunits[lo:hi] or hunits
                med = core[len(core) // 2]
                min_lot = min(units)
                q_key, p_key = key
                if med <= 0 or min_lot >= med:
                    continue
                sell_net = med * (1 - FEE)
                profit = sell_net - min_lot
                pct = profit / min_lot * 100
                if pct < 3 or pct > 80:
                    # отсекаем мусорные 4000%
                    continue
                if min_lot < 500:
                    continue
                qlt_label = QLT_NAME.get(q_key) if q_key >= 0 else None
                deals.append(
                    {
                        "item": pack_item(it),
                        "min_price": round(min_lot),
                        "median": round(med),
                        "profit": round(profit),
                        "discount": round(pct, 1),
                        "profit_pct": round(pct, 1),
                        "price": round(min_lot),
                        "lots": len(units),
                        "sold_day": round(len(hunits) / max(1.0, 2.0), 1),
                        "qlt": q_key if q_key >= 0 else None,
                        "ptn": p_key if p_key >= 0 else None,
                        "rarity": qlt_label,
                        "upgrade": p_key if p_key >= 0 else None,
                    }
                )

    deals.sort(key=lambda d: d["discount"], reverse=True)
    # unique by item+rarity keep best
    seen = set()
    uniq = []
    for d in deals:
        k = ((d.get("item") or {}).get("id"), d.get("qlt"), d.get("ptn"))
        if k in seen:
            continue
        seen.add(k)
        uniq.append(d)

    _DEALS_CACHE["ts"] = time.time()
    _DEALS_CACHE["data"] = uniq
    _DEALS_CACHE["region"] = region
    return {"region": region, "deals": uniq[:limit], "fee": FEE, "cached": False}


@app.get("/api/feed")
async def market_feed(
    region: str = Query("RU"),
    user_id: int | None = Query(None),
):
    import asyncio, time
    from datetime import datetime, timezone

    if user_id is not None and not has_premium(user_id):
        return {
            "region": region,
            "cached": False,
            "ending": [],
            "newest": [],
            "stacks": [],
            "liquid": [],
            "items_total": len(ITEM_INDEX),
            "premium_required": True,
        }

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

    sample = _pick_sample(8)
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
        results = await asyncio.gather(*[_fetch_lots_hist(region, it) for it in chunk])
        for it, lots_data, hist_data in results:
            if not lots_data:
                continue
            lots = lots_data.get("lots") or []
            hist = (hist_data or {}).get("prices") or []
            total = lots_data.get("total") or len(lots)
            packed = pack_item(it)

            # sold/day по timestamps истории
            sold_day = 0.0
            if hist:
                times = []
                for h in hist:
                    t = h.get("time")
                    if not t:
                        continue
                    try:
                        times.append(datetime.fromisoformat(str(t).replace("Z", "+00:00")).timestamp())
                    except Exception:
                        pass
                if len(times) >= 2:
                    span = max(times) - min(times)
                    days = max(span / 86400.0, 0.25)
                    sold_day = round(len(times) / days, 1)
                elif times:
                    sold_day = float(len(times))
            if sold_day >= 15:
                liquid.append({"item": packed, "lots": total, "sold_day": sold_day})

            for l in lots:
                unit = lot_unit_price(l)
                if not unit:
                    continue
                amount = l.get("amount") or 1
                # стак: amount>1 ИЛИ несколько штук в лоте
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
                if amount >= 2:
                    stacks.append(row)

            # если стаков мало — лоты с низкой ценой за шт при total>1 тоже
            if not any((l.get("amount") or 1) >= 2 for l in lots):
                # иногда amount=1 но продают пачками через несколько лотов — пропускаем
                pass

    ending = [r for r in ending if parse_t(r.get("endTime")) > now_ts]
    ending.sort(key=lambda r: parse_t(r.get("endTime")))
    newest.sort(key=lambda r: parse_t(r.get("startTime")), reverse=True)
    stacks.sort(key=lambda r: r["unit"])
    liquid.sort(key=lambda x: x.get("sold_day") or 0, reverse=True)

    # если стаков нет — добираем патроны/расходники отдельно
    if len(stacks) < 5:
        extra = [it for it in ITEM_INDEX if it.get("top") in ("bullet", "supply", "misc", "other")][:8]
        for it in extra:
            try:
                import asyncio as _aio
                data = await _aio.wait_for(
                    api_get(
                        f"/{region}/auction/{it['id']}/lots",
                        params={"limit": 20, "offset": 0, "sort": "buyout_price", "order": "asc"},
                    ),
                    timeout=10.0,
                )
            except Exception:
                continue
            packed = pack_item(it)
            for l in data.get("lots") or []:
                amt = l.get("amount") or l.get("quantity") or 1
                try:
                    amt = int(amt)
                except Exception:
                    amt = 1
                if amt < 2:
                    continue
                unit = lot_unit_price(l)
                if not unit:
                    continue
                stacks.append({
                    "item": packed,
                    "price": round(unit * amt),
                    "unit": round(unit),
                    "amount": amt,
                    "endTime": l.get("endTime"),
                    "startTime": l.get("startTime"),
                    "total_lots": data.get("total") or 0,
                })
        stacks.sort(key=lambda r: r["unit"])

    _FEED_CACHE.update(
        {
            "ts": time.time(),
            "region": region,
            "ending": ending[:25],
            "newest": newest[:25],
            "stacks": stacks[:25],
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


def _load_user_data() -> dict:
    import json
    try:
        if os.path.exists(USER_DATA_FILE):
            with open(USER_DATA_FILE, "r", encoding="utf-8") as f:
                return json.load(f)
    except Exception as e:
        print("user_data load", e)
    return {}


def _save_user_data(data: dict) -> None:
    import json
    try:
        with open(USER_DATA_FILE, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
    except Exception as e:
        print("user_data save", e)


def _user_bucket(uid) -> dict:
    data = _load_user_data()
    key = str(uid)
    if key not in data:
        data[key] = {
            "watchlist": [],
            "blacklist": [],
            "quiet": {"on": False, "from": 23, "to": 8},
            "journal": [],
        }
        _save_user_data(data)
    return data[key]


def _in_quiet_hours(uid) -> bool:
    b = _user_bucket(uid)
    q = b.get("quiet") or {}
    if not q.get("on"):
        return False
    try:
        now_h = datetime.now(timezone.utc).astimezone(
            timezone(timedelta(hours=3))
        ).hour  # MSK
        a, b_ = int(q.get("from", 23)), int(q.get("to", 8))
        if a == b_:
            return False
        if a < b_:
            return a <= now_h < b_
        return now_h >= a or now_h < b_
    except Exception:
        return False


@app.post("/api/alerts/register")
async def alerts_register(payload: dict):
    chat_id = payload.get("chat_id")
    if not chat_id:
        raise HTTPException(400, "chat_id required")
    min_pct = float(payload.get("min_pct") or 10)
    on = bool(payload.get("on", True))
    prev = _ALERT_SUBS.get(int(chat_id)) or {}
    _ALERT_SUBS[int(chat_id)] = {
        "min_pct": min_pct,
        "on": on,
        "last_ids": prev.get("last_ids") or [],
    }
    return {"ok": True, "chat_id": int(chat_id), "min_pct": min_pct, "on": on}


@app.get("/api/alerts/status")
async def alerts_status(chat_id: int = Query(...)):
    sub = _ALERT_SUBS.get(int(chat_id))
    bucket = _user_bucket(chat_id)
    if not sub:
        return {
            "on": False,
            "min_pct": 10,
            "registered": False,
            "quiet": bucket.get("quiet"),
        }
    return {
        "on": sub["on"],
        "min_pct": sub["min_pct"],
        "registered": True,
        "quiet": bucket.get("quiet"),
    }


@app.get("/api/user/settings")
async def user_settings(user_id: int = Query(...)):
    b = _user_bucket(user_id)
    return {
        "watchlist": b.get("watchlist") or [],
        "blacklist": b.get("blacklist") or [],
        "quiet": b.get("quiet") or {"on": False, "from": 23, "to": 8},
        "journal": (b.get("journal") or [])[-30:],
    }


@app.post("/api/user/watchlist")
async def user_watchlist(payload: dict):
    uid = payload.get("user_id")
    if not uid:
        raise HTTPException(400, "user_id required")
    data = _load_user_data()
    key = str(uid)
    b = data.get(key) or _user_bucket(uid)
    action = payload.get("action") or "add"
    if action == "set":
        b["watchlist"] = payload.get("items") or []
    elif action == "remove":
        iid = payload.get("item_id")
        b["watchlist"] = [w for w in (b.get("watchlist") or []) if w.get("id") != iid]
    else:
        item = payload.get("item") or {}
        if not item.get("id"):
            raise HTTPException(400, "item required")
        wl = [w for w in (b.get("watchlist") or []) if w.get("id") != item["id"]]
        wl.append({
            "id": item["id"],
            "name": item.get("name") or item["id"],
            "max_price": payload.get("max_price"),
            "min_pct": payload.get("min_pct") or 10,
            "qlt": payload.get("qlt"),
        })
        b["watchlist"] = wl[-30:]
    data[key] = b
    _save_user_data(data)
    return {"ok": True, "watchlist": b["watchlist"]}


@app.post("/api/user/blacklist")
async def user_blacklist(payload: dict):
    uid = payload.get("user_id")
    if not uid:
        raise HTTPException(400, "user_id required")
    data = _load_user_data()
    key = str(uid)
    b = data.get(key) or _user_bucket(uid)
    action = payload.get("action") or "add"
    iid = payload.get("item_id")
    name = payload.get("name") or iid
    bl = b.get("blacklist") or []
    if action == "remove":
        bl = [x for x in bl if x.get("id") != iid]
    else:
        bl = [x for x in bl if x.get("id") != iid]
        bl.append({"id": iid, "name": name})
        bl = bl[-50:]
    b["blacklist"] = bl
    data[key] = b
    _save_user_data(data)
    return {"ok": True, "blacklist": bl}


@app.post("/api/user/quiet")
async def user_quiet(payload: dict):
    uid = payload.get("user_id")
    if not uid:
        raise HTTPException(400, "user_id required")
    data = _load_user_data()
    key = str(uid)
    b = data.get(key) or _user_bucket(uid)
    b["quiet"] = {
        "on": bool(payload.get("on")),
        "from": int(payload.get("from", 23)),
        "to": int(payload.get("to", 8)),
    }
    data[key] = b
    _save_user_data(data)
    return {"ok": True, "quiet": b["quiet"]}


@app.post("/api/user/journal")
async def user_journal(payload: dict):
    uid = payload.get("user_id")
    if not uid:
        raise HTTPException(400, "user_id required")
    data = _load_user_data()
    key = str(uid)
    b = data.get(key) or _user_bucket(uid)
    entry = {
        "ts": datetime.now(timezone.utc).isoformat(),
        "name": payload.get("name") or "?",
        "buy": payload.get("buy"),
        "sell": payload.get("sell"),
        "note": payload.get("note") or "",
    }
    try:
        buy, sell = float(entry["buy"] or 0), float(entry["sell"] or 0)
        entry["profit"] = round(sell * 0.95 - buy)
        entry["pct"] = round((entry["profit"] / buy) * 100, 1) if buy else 0
    except Exception:
        entry["profit"] = 0
        entry["pct"] = 0
    j = b.get("journal") or []
    j.append(entry)
    b["journal"] = j[-50:]
    data[key] = b
    _save_user_data(data)
    return {"ok": True, "entry": entry, "journal": b["journal"]}


@app.get("/api/item/stats")
async def item_stats(item_id: str = Query(...), region: str = Query("RU")):
    """Медианы по редкостям + подсказка профита."""
    try:
        hist = await api_get(
            f"/{region}/auction/{item_id}/history",
            params={"limit": 100, "offset": 0},
        )
    except Exception as e:
        raise HTTPException(502, str(e)[:200])
    rows = hist.get("prices") or hist.get("history") or []
    by_q: dict = {}
    for h in rows:
        add = h.get("additional") or {}
        q = add.get("qlt")
        if q is None:
            q = "_"
        price = h.get("price") or h.get("buyoutPrice") or 0
        amt = h.get("amount") or 1
        try:
            unit = float(price) / max(int(amt), 1)
        except Exception:
            continue
        if unit <= 0:
            continue
        by_q.setdefault(str(q), []).append(unit)

    def med(arr):
        arr = sorted(arr)
        if not arr:
            return None
        m = len(arr) // 2
        return arr[m] if len(arr) % 2 else (arr[m - 1] + arr[m]) / 2

    qlt_names = {
        "0": "Обычный", "1": "Необычный", "2": "Особый",
        "3": "Редкий", "4": "Исключительный", "5": "Легендарный", "_": "Все",
    }
    table = []
    for q, arr in sorted(by_q.items(), key=lambda x: x[0]):
        m = med(arr)
        table.append({
            "qlt": q,
            "name": qlt_names.get(str(q), str(q)),
            "median": round(m) if m else None,
            "min": round(min(arr)),
            "max": round(max(arr)),
            "sales": len(arr),
        })
    return {"item_id": item_id, "region": region, "by_rarity": table}


async def _send_deal_alert(chat_id: int, deal: dict, title: str = "Выгодный лот"):
    item = deal.get("item") or {}
    name = item.get("name") or "?"
    pct = deal.get("profit_pct") or deal.get("discount") or 0
    price = deal.get("price") or deal.get("min_price")
    median = deal.get("median")
    rar = deal.get("rarity") or ""
    caption = (
        f"🔥 <b>{title}</b>\n"
        f"<b>{name}</b>"
        + (f" · {rar}" if rar else "")
        + f"\n💰 Лот: <b>{fmt_money(price)}</b>"
        + (f"\n📊 Медиана: {fmt_money(median)}" if median else "")
        + f"\n📈 Профит: <b>+{float(pct):.0f}%</b> после 5%"
    )
    icon = item_icon_url(item)
    try:
        if icon:
            await bot.send_photo(chat_id, photo=icon, caption=caption)
        else:
            await bot.send_message(chat_id, caption)
    except Exception as e:
        print("photo fail", e)
        try:
            await bot.send_message(chat_id, caption)
        except Exception as e2:
            print("msg fail", chat_id, e2)


async def _notify_deals_loop():
    import asyncio
    while True:
        try:
            await asyncio.sleep(90)
            if not bot or not _ALERT_SUBS:
                continue
            try:
                deals_resp = await get_deals(region="RU", limit=20)
            except Exception:
                continue
            deals = deals_resp.get("deals") or []
            for chat_id, sub in list(_ALERT_SUBS.items()):
                if not sub.get("on"):
                    continue
                if _in_quiet_hours(chat_id):
                    continue
                if not has_premium(chat_id) and not is_admin(chat_id):
                    continue
                min_pct = float(sub.get("min_pct") or 10)
                bucket = _user_bucket(chat_id)
                bl = {x.get("id") for x in (bucket.get("blacklist") or [])}
                last = set(sub.get("last_ids") or [])
                hits = []
                for d in deals:
                    it = d.get("item") or {}
                    if it.get("id") in bl:
                        continue
                    pct = d.get("profit_pct") if d.get("profit_pct") is not None else d.get("discount")
                    try:
                        pct = float(pct or 0)
                    except Exception:
                        pct = 0
                    if pct < min_pct:
                        continue
                    key = f"{it.get('id')}:{d.get('price') or d.get('min_price')}"
                    if key in last:
                        continue
                    hits.append((key, d, pct))
                hits.sort(key=lambda x: -x[2])
                hits = hits[:3]
                if not hits:
                    continue
                new_last = list(last)
                for key, d, _ in hits:
                    await _send_deal_alert(chat_id, d)
                    new_last.append(key)
                sub["last_ids"] = new_last[-40:]
                _ALERT_SUBS[chat_id] = sub

                # вотчлист-снайпер
                for w in (bucket.get("watchlist") or [])[:10]:
                    try:
                        data = await api_get(
                            f"/RU/auction/{w['id']}/lots",
                            params={"limit": 5, "offset": 0, "sort": "buyout_price", "order": "asc"},
                        )
                    except Exception:
                        continue
                    lots = data.get("lots") or []
                    if not lots:
                        continue
                    unit = lot_unit_price(lots[0])
                    if not unit:
                        continue
                    max_p = w.get("max_price")
                    if max_p and unit > float(max_p):
                        continue
                    deal = {
                        "item": {"id": w["id"], "name": w.get("name"), "icon": ""},
                        "price": unit,
                        "profit_pct": w.get("min_pct") or min_pct,
                        "median": max_p,
                    }
                    # enrich icon from index
                    for it in ITEM_INDEX:
                        if it["id"] == w["id"]:
                            deal["item"] = pack_item(it)
                            break
                    await _send_deal_alert(chat_id, deal, title="Вотчлист")
        except Exception as e:
            print("notify loop", e)





# ---------- подписки (Stars) ----------


PLANS = {
    "week": {"stars": 50, "days": 7, "title": "STALZONE Premium 7 days"},
    "month": {"stars": 150, "days": 30, "title": "STALZONE Premium 30 days"},
}

# Стартовые админы из env: ADMIN_IDS=123,456 + admins.json в DATA_DIR
def _bootstrap_admins() -> set:
    global _ADMIN_IDS_CACHE
    if _ADMIN_IDS_CACHE is not None:
        return set(_ADMIN_IDS_CACHE)
    import json
    ids = set()
    raw = (os.getenv("ADMIN_IDS") or "").strip()
    for part in raw.replace(";", ",").split(","):
        part = part.strip()
        if part.isdigit():
            ids.add(int(part))
    try:
        path = Path(ADMINS_FILE)
        if path.exists():
            with open(path, "r", encoding="utf-8") as f:
                data = json.load(f)
            for x in data.get("ids") or []:
                ids.add(int(x))
    except Exception as e:
        print("admins load", e)
    _ADMIN_IDS_CACHE = set(ids)
    return set(ids)


def _save_admins(ids: set) -> None:
    global _ADMIN_IDS_CACHE
    import json
    _ADMIN_IDS_CACHE = set(ids)
    try:
        path = Path(ADMINS_FILE)
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            json.dump({"ids": sorted(int(x) for x in ids)}, f, ensure_ascii=False, indent=2)
        print("admins saved", sorted(ids), "->", path)
    except Exception as e:
        print("admins save FAIL", e)


def is_admin(user_id) -> bool:
    try:
        return int(user_id) in _bootstrap_admins()
    except Exception:
        return False


def has_premium(user_id) -> bool:
    """Админы всегда с полным доступом."""
    if is_admin(user_id):
        return True
    return get_sub(user_id) is not None


def _load_subs() -> dict:
    global _SUBS_CACHE
    if _SUBS_CACHE is not None:
        return dict(_SUBS_CACHE)
    import json
    try:
        path = Path(SUBS_FILE)
        if path.exists():
            with open(path, "r", encoding="utf-8") as f:
                _SUBS_CACHE = json.load(f)
                return dict(_SUBS_CACHE)
    except Exception as e:
        print("subs load", e)
    _SUBS_CACHE = {}
    return {}


def _save_subs(data: dict) -> None:
    global _SUBS_CACHE
    import json
    _SUBS_CACHE = dict(data)
    try:
        path = Path(SUBS_FILE)
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
        print("subs saved", len(data), "->", path)
    except Exception as e:
        print("subs save FAIL", e)


def get_sub(user_id) -> dict | None:
    subs = _load_subs()
    row = subs.get(str(user_id))
    if not row:
        return None
    try:
        until = datetime.fromisoformat(row["until"])
        if until.tzinfo is None:
            until = until.replace(tzinfo=timezone.utc)
    except Exception:
        return None
    if until < datetime.now(timezone.utc):
        return None
    return {"until": until.isoformat(), "plan": row.get("plan")}


def grant_sub(user_id: int, plan: str) -> dict:
    cfg = PLANS.get(plan) or PLANS["week"]
    subs = _load_subs()
    now = datetime.now(timezone.utc)
    existing = get_sub(user_id)
    if existing:
        base = datetime.fromisoformat(existing["until"])
        if base.tzinfo is None:
            base = base.replace(tzinfo=timezone.utc)
        if base < now:
            base = now
    else:
        base = now
    until = base + timedelta(days=int(cfg["days"]))
    subs[str(user_id)] = {"until": until.isoformat(), "plan": plan}
    _save_subs(subs)
    return {"until": until.isoformat(), "plan": plan}




_MOVERS_CACHE: dict = {"ts": 0, "data": None, "region": ""}


@app.get("/api/movers")
async def api_movers(region: str = Query("RU"), limit: int = Query(8, ge=1, le=20)):
    """Движение цен по реальной истории продаж. Кэш 120с. На слабом хосте первый запрос дольше."""
    import asyncio, time

    now = time.time()
    if (
        _MOVERS_CACHE.get("data") is not None
        and _MOVERS_CACHE.get("region") == region
        and now - _MOVERS_CACHE.get("ts", 0) < 120
    ):
        return {"region": region, "movers": (_MOVERS_CACHE["data"] or [])[:limit], "cached": True}

    sample = _pick_sample(10)

    async def hist_only(it):
        try:
            data = await api_get(
                f"/{region}/auction/{it['id']}/history",
                params={"limit": 80, "offset": 0},
            )
            return it, data
        except Exception:
            return it, None

    results = await asyncio.gather(*[hist_only(it) for it in sample])
    out = []
    for it, hist_data in results:
        if not hist_data:
            continue
        prices = hist_data.get("prices") or []
        if len(prices) < 4:
            continue
        day, older = [], []
        for p in prices:
            if not p.get("price"):
                continue
            try:
                ts = datetime.fromisoformat(str(p["time"]).replace("Z", "+00:00")).timestamp()
            except Exception:
                continue
            unit = p["price"] / max(1, p.get("amount") or 1)
            age = now - ts
            if age <= 86400:
                day.append(unit)
            elif age <= 86400 * 4:
                older.append(unit)
        if len(day) < 2 or len(older) < 2:
            units = [p["price"] / max(1, p.get("amount") or 1) for p in prices if p.get("price")]
            if len(units) < 4:
                continue
            mid = len(units) // 2
            older, day = units[:mid], units[mid:]
        day_s, old_s = sorted(day), sorted(older)
        now_p = day_s[len(day_s) // 2]
        was_p = old_s[len(old_s) // 2]
        if was_p <= 0:
            continue
        ch = (now_p - was_p) / was_p * 100
        if abs(ch) < 2:
            continue
        out.append({
            "item": pack_item(it),
            "price_now": round(now_p),
            "price_was": round(was_p),
            "change_pct": round(ch, 1),
        })

    out.sort(key=lambda x: abs(x["change_pct"]), reverse=True)
    _MOVERS_CACHE.update({"ts": now, "data": out[:20], "region": region})
    return {"region": region, "movers": out[:limit], "cached": False}



    sample = _pick_sample(6)
    tasks = [_fetch_lots_hist(region, it) for it in sample]
    results = await asyncio.gather(*tasks)
    for it, lots_data, hist_data in results:
        if not hist_data:
            continue
        prices = hist_data.get("prices") or []
        if len(prices) < 4:
            continue
        units = []
        for p in prices:
            if not p.get("price"):
                continue
            units.append(p["price"] / max(1, p.get("amount") or 1))
        if len(units) < 4:
            continue
        mid = len(units) // 2
        was_p = sorted(units[:mid])[len(units[:mid]) // 2]
        now_p = sorted(units[mid:])[len(units[mid:]) // 2]
        if was_p <= 0:
            continue
        ch = (now_p - was_p) / was_p * 100
        if abs(ch) < 2:
            continue
        out.append({
            "item": pack_item(it),
            "price_now": round(now_p),
            "price_was": round(was_p),
            "change_pct": round(ch, 1),
        })
    out.sort(key=lambda x: abs(x["change_pct"]), reverse=True)
    _MOVERS_CACHE.update({"ts": now, "data": out[:20], "region": region})
    return {"region": region, "movers": out[:limit], "cached": False, "source": "hist"}



# ----- player profile + trust factor -----


def _load_trust() -> dict:
    try:
        if TRUST_PATH.exists():
            return json.loads(TRUST_PATH.read_text(encoding="utf-8"))
    except Exception:
        pass
    return {}


def _save_trust(data: dict) -> None:
    try:
        TRUST_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=0), encoding="utf-8")
    except Exception as e:
        print("trust save", e)


def _trust_score(entry: dict) -> int:
    likes = int(entry.get("likes") or 0)
    reps = [r for r in (entry.get("reports") or []) if r.get("type") != "like"]
    # likes +, real reports -, likes never count as reports
    score = 50 + likes * 8 - len(reps) * 12
    return max(0, min(100, score))


@app.get("/api/player/{region}/{name}")
async def api_player(region: str, name: str):
    """Публичный профиль персонажа EXBO."""
    name = name.strip()
    if not name or len(name) > 32:
        raise HTTPException(400, "bad name")
    try:
        data = await api_get(f"/{region}/character/by-name/{name}/profile")
        if isinstance(data, dict):
            data["ok"] = True
            return data
        return {"ok": True, "raw": data}
    except HTTPException as e:
        return {"ok": False, "status": e.status_code, "error": str(e.detail)[:200]}
    except Exception as e:
        return {"ok": False, "error": str(e)[:200]}


@app.get("/api/trust/{name}")
async def api_trust_get(name: str):
    key = name.strip().lower()
    data = _load_trust()
    entry = data.get(key) or {"likes": 0, "reports": [], "liked_by": []}
    reps = entry.get("reports") or []
    real = [r for r in reps if r.get("type") != "like"]
    return {
        "name": name.strip(),
        "score": _trust_score(entry),
        "likes": entry.get("likes") or 0,
        "reports_count": len(real),
        "reports": list(reversed(reps))[:40],
    }


@app.post("/api/trust/{name}/like")
async def api_trust_like(name: str, body: dict = None):
    body = body or {}
    key = name.strip().lower()
    uid = str(body.get("uid") or "0")
    data = _load_trust()
    entry = data.get(key) or {"likes": 0, "reports": [], "liked_by": []}
    liked = entry.setdefault("liked_by", [])
    if uid and uid not in liked:
        liked.append(uid)
        entry["likes"] = len(liked)
        entry.setdefault("reports", []).append({
            "type": "like", "reason": "trust", "text": "Отмечен как надёжный",
            "ts": int(__import__("time").time() * 1000), "uid": uid,
        })
    data[key] = entry
    _save_trust(data)
    return {"ok": True, "score": _trust_score(entry), "likes": entry["likes"]}


@app.post("/api/trust/{name}/report")
async def api_trust_report(name: str, body: dict = None):
    body = body or {}
    key = name.strip().lower()
    uid = str(body.get("uid") or "0")
    reason = str(body.get("reason") or "other")[:32]
    text = str(body.get("text") or "")[:400]
    data = _load_trust()
    entry = data.get(key) or {"likes": 0, "reports": [], "liked_by": []}
    # soft anti-spam: same uid+reason last hour
    now = int(__import__("time").time() * 1000)
    recent = [
        r for r in (entry.get("reports") or [])
        if r.get("uid") == uid and r.get("reason") == reason and now - int(r.get("ts") or 0) < 3600_000
    ]
    if len(recent) >= 2:
        return {"ok": False, "error": "too_many"}
    entry.setdefault("reports", []).append({
        "type": "report", "reason": reason, "text": text, "ts": now, "uid": uid,
    })
    data[key] = entry
    _save_trust(data)
    return {"ok": True, "score": _trust_score(entry), "reports_count": len(entry["reports"])}




def _item_brief(iid: str) -> dict:
    it = ITEM_BY_ID.get(iid) or {}
    return {
        "id": iid,
        "name": it.get("name") or iid,
        "icon": it.get("icon") or "",
        "top": it.get("top") or "",
    }


async def _median_unit(region: str, item_id: str) -> float | None:
    try:
        data = await api_get(
            f"/{region}/auction/{item_id}/history",
            params={"limit": 40, "offset": 0},
        )
        prices = data.get("prices") or []
        units = []
        for p in prices:
            if not p.get("price"):
                continue
            units.append(p["price"] / max(1, p.get("amount") or 1))
        if len(units) < 2:
            return None
        units.sort()
        return units[len(units) // 2]
    except Exception:
        return None




@app.get("/api/craft/deals")
async def craft_deals(region: str = Query("RU"), limit: int = Query(12, ge=1, le=20)):
    """Горизонтальная подборка выгодных крафтов (быстрая выборка)."""
    import asyncio, random

    # кандидаты: hideout recipes with few ingredients
    cands = []
    for rid, recs in CRAFT_BY_RESULT.items():
        for rec in recs:
            if rec.get("type") != "hideout":
                continue
            ings = rec.get("ingredients") or []
            if not ings or len(ings) > 6:
                continue
            cands.append((rid, rec))
    if not cands:
        return {"deals": []}
    random.shuffle(cands)
    cands = cands[:18]

    async def one(rid, rec):
        sell = await _median_unit(region, rid)
        if not sell:
            return None
        cost = float(rec.get("money_cost") or 0)
        missing = 0
        for ing in rec.get("ingredients") or []:
            u = await _median_unit(region, ing["id"])
            if u is None:
                missing += 1
                continue
            cost += u * int(ing.get("amount") or 1)
        if missing > 1:
            return None
        res_amt = max(1, int(rec.get("result_amount") or 1))
        cost_per = cost / res_amt
        net = sell * 0.95
        profit = net - cost_per
        if profit < 500:  # отсекаем копейки
            return None
        it = _item_brief(rid)
        pct = profit / cost_per * 100 if cost_per else 0
        return {
            "item": it,
            "profit": round(profit),
            "pct": round(pct, 1),
            "cost": round(cost_per),
            "sell_net": round(net),
            "category": rec.get("category") or "",
        }

    rows = await asyncio.gather(*[one(rid, rec) for rid, rec in cands])
    deals = [x for x in rows if x]
    deals.sort(key=lambda d: d["profit"], reverse=True)
    return {"deals": deals[:limit], "region": region}


@app.get("/api/craft/search")
async def craft_search(q: str = Query(""), limit: int = Query(20, ge=1, le=40)):
    qn = (q or "").strip().lower()
    if len(qn) < 1:
        return {"results": []}
    # приоритет предметам у которых есть рецепт
    scored = []
    for it in ITEM_INDEX:
        name = it.get("name_l") or it.get("name", "").lower()
        if qn not in name and qn not in it.get("id", ""):
            continue
        has = 1 if it["id"] in CRAFT_BY_RESULT else 0
        scored.append((has, it))
    scored.sort(key=lambda x: (-x[0], x[1].get("name") or ""))
    out = []
    for has, it in scored[:limit]:
        out.append({
            "id": it["id"],
            "name": it["name"],
            "icon": it.get("icon") or "",
            "has_craft": bool(has),
            "top": it.get("top") or "",
        })
    return {"results": out}


@app.get("/api/craft/{item_id}")
async def craft_item(item_id: str, region: str = Query("RU")):
    """Рецепты крафта/бартера + оценка стоимости ингредиентов и цены продажи."""
    import asyncio

    recipes = CRAFT_BY_RESULT.get(item_id) or []
    if not recipes:
        # всё равно вернём sell price
        sell = await _median_unit(region, item_id)
        return {
            "item": _item_brief(item_id),
            "recipes": [],
            "sell_median": round(sell) if sell else None,
            "sell_net": round(sell * 0.95) if sell else None,
            "fee": 0.05,
        }

    # unique ingredient ids
    ing_ids = set()
    for rec in recipes:
        for ing in rec.get("ingredients") or []:
            if ing.get("id"):
                ing_ids.add(ing["id"])
    ing_ids.add(item_id)

    # parallel medians (cap)
    ids = list(ing_ids)[:24]
    meds = await asyncio.gather(*[_median_unit(region, i) for i in ids])
    price_map = {i: m for i, m in zip(ids, meds)}

    sell = price_map.get(item_id)
    out_recipes = []
    for rec in recipes[:12]:
        lines = []
        craft_cost = float(rec.get("money_cost") or 0)
        missing = 0
        for ing in rec.get("ingredients") or []:
            iid = ing["id"]
            amt = int(ing.get("amount") or 1)
            unit = price_map.get(iid)
            line_cost = (unit * amt) if unit else None
            if line_cost is None:
                missing += 1
            else:
                craft_cost += line_cost
            lines.append({
                "item": _item_brief(iid),
                "amount": amt,
                "unit_price": round(unit) if unit else None,
                "line_cost": round(line_cost) if line_cost else None,
            })
        res_amt = int(rec.get("result_amount") or 1)
        cost_per = craft_cost / res_amt if res_amt else craft_cost
        profit = (sell * 0.95 - cost_per) if sell is not None else None
        out_recipes.append({
            "type": rec.get("type"),
            "bench": rec.get("bench"),
            "category": rec.get("category"),
            "subcategory": rec.get("subcategory"),
            "energy": rec.get("energy") or 0,
            "money_cost": rec.get("money_cost") or 0,
            "result_amount": res_amt,
            "ingredients": lines,
            "craft_cost": round(craft_cost),
            "cost_per_item": round(cost_per),
            "profit_per_item": round(profit) if profit is not None else None,
            "prices_missing": missing,
        })

    out_recipes.sort(
        key=lambda r: (r["profit_per_item"] is None, -(r["profit_per_item"] or -10**18))
    )
    return {
        "item": _item_brief(item_id),
        "recipes": out_recipes,
        "sell_median": round(sell) if sell else None,
        "sell_net": round(sell * 0.95) if sell else None,
        "fee": 0.05,
        "region": region,
    }


@app.get("/api/access")
async def api_access(user_id: int = Query(...)):
    try:
        sub = get_sub(user_id)
    except Exception as e:
        print("get_sub err", e)
        sub = None
    try:
        admin = is_admin(user_id)
    except Exception as e:
        print("is_admin err", e)
        admin = False
    premium = bool(admin) or bool(sub)
    return {
        "user_id": user_id,
        "premium": premium,
        "admin": bool(admin),
        "until": (sub.get("until") if sub else None) or ("admin" if admin else None),
        "plan": ("admin" if admin else (sub.get("plan") if sub else None)),
        "free_tabs": ["market"],
        "plans": {
            "week": {"stars": 50, "days": 7},
            "month": {"stars": 150, "days": 30},
        },
    }


@app.post("/api/invoice")
async def create_invoice(payload: dict):
    """Ссылка на оплату Stars для Mini App (openInvoice)."""
    if not bot:
        raise HTTPException(503, "Bot not configured")
    user_id = payload.get("user_id")
    plan = payload.get("plan") or "week"
    if not user_id:
        raise HTTPException(400, "user_id required")
    cfg = PLANS.get(plan)
    if not cfg:
        raise HTTPException(400, "unknown plan")
    prices = [LabeledPrice(label=cfg["title"], amount=int(cfg["stars"]))]
    try:
        link = await bot.create_invoice_link(
            title=cfg["title"],
            description="Главная, выгодные лоты и алерты STALZONE",
            payload=f"sub:{plan}:{user_id}",
            currency="XTR",
            prices=prices,
            provider_token="",
        )
    except Exception as e:
        raise HTTPException(500, f"invoice error: {e}")
    return {"ok": True, "link": link, "plan": plan, "stars": cfg["stars"]}


@app.post("/api/admin/grant")
async def admin_grant(payload: dict):
    """Выдать подписку: {admin_id, user_id, plan|days}"""
    admin_id = payload.get("admin_id")
    if not admin_id or not is_admin(admin_id):
        raise HTTPException(403, "Не админ")
    uid = payload.get("user_id")
    if not uid:
        raise HTTPException(400, "user_id required")
    plan = payload.get("plan")
    days = payload.get("days")
    if days:
        # кастомные дни
        subs = _load_subs()
        now = datetime.now(timezone.utc)
        existing = get_sub(uid)
        if existing:
            base = datetime.fromisoformat(existing["until"])
            if base.tzinfo is None:
                base = base.replace(tzinfo=timezone.utc)
            if base < now:
                base = now
        else:
            base = now
        until = base + timedelta(days=int(days))
        subs[str(uid)] = {"until": until.isoformat(), "plan": f"grant_{days}d"}
        _save_subs(subs)
        granted = {"until": until.isoformat(), "plan": f"grant_{days}d"}
    else:
        granted = grant_sub(int(uid), plan or "month")
    return {"ok": True, "user_id": int(uid), **granted}


@app.post("/api/admin/revoke")
async def admin_revoke(payload: dict):
    admin_id = payload.get("admin_id")
    if not admin_id or not is_admin(admin_id):
        raise HTTPException(403, "Не админ")
    uid = str(payload.get("user_id") or "")
    subs = _load_subs()
    if uid in subs:
        del subs[uid]
        _save_subs(subs)
    return {"ok": True, "user_id": uid}





@app.post("/api/admin/add")
async def admin_add(payload: dict):
    admin_id = payload.get("admin_id")
    if not admin_id or not is_admin(admin_id):
        raise HTTPException(403, "Не админ")
    uid = int(payload.get("user_id"))
    ids = _bootstrap_admins()
    ids.add(uid)
    _save_admins(ids)
    return {"ok": True, "admins": sorted(ids)}


@app.post("/api/admin/remove")
async def admin_remove(payload: dict):
    admin_id = payload.get("admin_id")
    if not admin_id or not is_admin(admin_id):
        raise HTTPException(403, "Не админ")
    uid = int(payload.get("user_id"))
    ids = _bootstrap_admins()
    ids.discard(uid)
    _save_admins(ids)
    return {"ok": True, "admins": sorted(ids)}


@app.get("/api/admin/list")
async def admin_list(admin_id: int = Query(...)):
    if not is_admin(admin_id):
        raise HTTPException(403, "Не админ")
    subs = _load_subs()
    now = datetime.now(timezone.utc)
    active = []
    for uid, row in subs.items():
        try:
            until = datetime.fromisoformat(row["until"])
            if until.tzinfo is None:
                until = until.replace(tzinfo=timezone.utc)
            if until >= now:
                active.append({"user_id": int(uid), "until": row["until"], "plan": row.get("plan")})
        except Exception:
            pass
    return {"admins": sorted(_bootstrap_admins()), "subs": active}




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
            "Команды: /buy · /status · /alert_on · /alert_off · /alert_min 15",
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

    @dp.message(Command("buy"))
    async def cmd_buy(message: types.Message):
        kb = InlineKeyboardMarkup(
            inline_keyboard=[
                [InlineKeyboardButton(text="7 дней — 50 ⭐", callback_data="buy:week")],
                [InlineKeyboardButton(text="30 дней — 150 ⭐", callback_data="buy:month")],
            ]
        )
        status = get_sub(message.from_user.id)
        extra = ""
        if status:
            extra = f"\n\nСейчас активно до <code>{status['until'][:16]}</code>"
        await message.answer(
            "<b>Подписка STALZONE</b>\n"
            "Бесплатно: вкладка <b>Рынок</b>\n"
            "По подписке: Главная, выгодные лоты, ленты, алерты."
            + extra,
            reply_markup=kb,
        )

    @dp.message(Command("status"))
    async def cmd_status(message: types.Message):
        st = get_sub(message.from_user.id)
        if st:
            await message.answer(
                f"Подписка активна до <code>{st['until']}</code> (план: {st.get('plan')})"
            )
        else:
            await message.answer("Подписки нет. /buy — купить за Stars.")

    @dp.callback_query(lambda c: c.data and c.data.startswith("buy:"))
    async def cb_buy(query: types.CallbackQuery):
        plan = query.data.split(":", 1)[1]
        cfg = PLANS.get(plan)
        if not cfg:
            await query.answer("Неизвестный план", show_alert=True)
            return
        await query.answer()
        prices = [LabeledPrice(label=cfg["title"], amount=cfg["stars"])]
        await bot.send_invoice(
            chat_id=query.from_user.id,
            title=cfg["title"],
            description="Доступ к Главной, выгодным лотам и алертам",
            payload=f"sub:{plan}:{query.from_user.id}",
            currency="XTR",
            prices=prices,
            provider_token="",  # Stars
        )

    @dp.pre_checkout_query()
    async def pre_checkout(query: PreCheckoutQuery):
        await bot.answer_pre_checkout_query(query.id, ok=True)

    @dp.message(lambda m: m.successful_payment is not None)
    async def on_success_payment(message: Message):
        sp = message.successful_payment
        payload = sp.invoice_payload or ""
        # sub:week:123
        parts = payload.split(":")
        plan = parts[1] if len(parts) >= 2 else "week"
        uid = message.from_user.id
        granted = grant_sub(uid, plan)
        await message.answer(
            f"✅ Оплата прошла!\n"
            f"Подписка до <code>{granted['until'][:19]}</code>\n"
            f"Открой приложение — вкладка Главная разблокирована."
        )

    @dp.message(Command("grant"))
    async def cmd_grant(message: types.Message):
        if not is_admin(message.from_user.id):
            await message.answer("Нет прав.")
            return
        parts = (message.text or "").split()
        # /grant 123456 month | /grant 123456 14
        if len(parts) < 3:
            await message.answer("Формат:\n/grant USER_ID week|month\n/grant USER_ID 14")
            return
        try:
            uid = int(parts[1])
        except Exception:
            await message.answer("USER_ID должен быть числом")
            return
        arg = parts[2]
        if arg in PLANS:
            g = grant_sub(uid, arg)
        else:
            try:
                days = int(arg)
            except Exception:
                await message.answer("plan: week/month или число дней")
                return
            subs = _load_subs()
            now = datetime.now(timezone.utc)
            until = now + timedelta(days=days)
            subs[str(uid)] = {"until": until.isoformat(), "plan": f"grant_{days}d"}
            _save_subs(subs)
            g = {"until": until.isoformat(), "plan": f"grant_{days}d"}
        await message.answer(f"Выдано {uid} до {g['until'][:19]} ({g['plan']})")

    @dp.message(Command("revoke"))
    async def cmd_revoke(message: types.Message):
        if not is_admin(message.from_user.id):
            await message.answer("Нет прав.")
            return
        parts = (message.text or "").split()
        if len(parts) < 2:
            await message.answer("/revoke USER_ID")
            return
        uid = parts[1]
        subs = _load_subs()
        if uid in subs:
            del subs[uid]
            _save_subs(subs)
            await message.answer(f"Снято с {uid}")
        else:
            await message.answer("Подписки не было")

    @dp.message(Command("admin_add"))
    async def cmd_admin_add(message: types.Message):
        if not is_admin(message.from_user.id):
            await message.answer("Нет прав.")
            return
        parts = (message.text or "").split()
        if len(parts) < 2:
            await message.answer("/admin_add USER_ID")
            return
        uid = int(parts[1])
        ids = _bootstrap_admins()
        ids.add(uid)
        _save_admins(ids)
        await message.answer(f"Админ {uid} добавлен. Список: {sorted(ids)}")

    @dp.message(Command("admins"))
    async def cmd_admins(message: types.Message):
        if not is_admin(message.from_user.id):
            await message.answer("Нет прав.")
            return
        await message.answer("Админы: " + ", ".join(map(str, sorted(_bootstrap_admins()))))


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
    await load_craft_recipes()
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
