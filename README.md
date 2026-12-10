# STALZONE Auction Mini App (Prototype)

Прототип Telegram Mini App для отслеживания аукциона STALZONE.

## Быстрый деплой на Render (с телефона)

### 1. Создай репозиторий на GitHub
- Зайди на github.com → **New repository**
- Название: `stalzone-auction`
- Сделай **Public**
- Create repository

### 2. Залей код
С телефона самый простой способ:
1. На странице репозитория нажми **uploading an existing file**
2. Закинь **все** файлы и папки из этого проекта (`backend/`, `frontend/`, `requirements.txt`, `Procfile`, `render.yaml`, `README.md`)
3. Commit changes

### 3. Деплой на Render
1. Зайди на [render.com](https://render.com) → Sign Up (лучше через GitHub)
2. **New** → **Web Service**
3. Подключи репозиторий `stalzone-auction`
4. Настройки:
   - **Name**: `stalzone-auction`
   - **Language**: Python 3
   - **Build Command**: `pip install -r requirements.txt`
   - **Start Command**: `uvicorn backend.main:app --host 0.0.0.0 --port $PORT`
5. В разделе **Environment** добавь:
   - `BOT_TOKEN` = твой токен бота
   - `WEBAPP_URL` = (пока оставь пустым)
   - `USE_PRODUCTION` = `false`
6. Нажми **Create Web Service**

### 4. После первого деплоя
Render выдаст ссылку вида:
`https://stalzone-auction-xxxx.onrender.com`

1. Скопируй эту ссылку
2. Зайди в Render → твой сервис → **Environment**
3. Добавь / измени переменную:
   - `WEBAPP_URL` = `https://stalzone-auction-xxxx.onrender.com`
4. Save Changes (сервис перезапустится)

### 5. Проверка
Открой бота в Telegram → напиши `/start`  
Должна появиться кнопка **«Открыть аукцион»**.

Готово.

---

## Что умеет
- Поиск предметов
- Активные лоты + цена за штуку
- История продаж + средняя
- Работает через Demo API

Когда получишь Client ID/Secret — скажи, переключим на боевой API.
