# Логика проверки автомобиля инспектором

> **Документ создан:** 2026-06-01
> **Версия:** 1.0
> **Источник истины:** код в `backend/app/inspections/v2.py` + `frontend/app/inspector/*`
> **Цель:** зафиксировать текущее состояние логики физической инспекции, чтобы любая будущая итерация шла от понятной базы.

---

## Содержание

1. [Краткое резюме (TL;DR)](#1-краткое-резюме-tldr)
2. [Два слоя проверки — терминология](#2-два-слоя-проверки--терминология)
3. [Жизненный цикл инспекции](#3-жизненный-цикл-инспекции-step-by-step)
4. [Шаблон 60 пунктов — что именно проверяется](#4-шаблон-60-пунктов--что-именно-проверяется)
5. [Камера и фото](#5-камера-и-фото)
6. [OCR — VIN и одометр](#6-ocr--vin-и-одометр)
7. [Статусы и валидация](#7-статусы-и-валидация)
8. [Скоринг и рекомендация](#8-скоринг-и-рекомендация)
9. [Evidence-gap enforcement](#9-evidence-gap-enforcement-uх-4c)
10. [Скриншоты на реальном фронте](#10-скриншоты-на-реальном-фронте)
11. [Что РАБОТАЕТ / Что НЕ работает](#11-что-работает--что-не-работает)
12. [API-эндпоинты](#12-api-эндпоинты)

---

## 1. Краткое резюме (TL;DR)

Инспектор открывает инспекцию из своего кабинета → проходит **7 секций × 60 пунктов** → к каждому ставит статус (OK / Warning / Critical / N/A) → для 23 пунктов обязательна фотография через гайдед-камеру → для VIN/одометра запускается OCR (Gemini 2.5 Flash) → инспектор подтверждает значение → submit считает оценку 0-10 и рекомендацию (buy / buy_with_caution / avoid) → PDF + JSON доступны клиенту и админу.

**3 пункта `hard-enforced`** (VIN, одометр, регистрационный документ) **никогда** не дают submit без правильного фото; остальные `requiredMedia` можно «override» с записью в timeline.

---

## 2. Два слоя проверки — терминология

| Слой | Что это | Кем выполняется | Файл |
|---|---|---|---|
| **A. Pre-buy AI-предчек** | Авто-скоринг объявления (mobile.de и др.) по цене / году / пробегу / baseline | Backend, deterministic Python, БЕЗ инспектора | `backend/app/inspection/report.py` + `baselines.py` |
| **B. Физическая инспекция v2** | 60-пунктовый чеклист с фото + OCR, который проводит инспектор на месте | Инспектор через мобильное приложение | `backend/app/inspections/v2.py` + `frontend/app/inspector/*` |

В этом документе разбирается **слой B** — то, что реально делает инспектор на месте.

> Слой A работает отдельно: customer вставляет ссылку на mobile.de → парсер достаёт цену/пробег/год → `build_report()` выдаёт предварительный score 2-10 и summary на DE. Этот слой *рекомендует* физическую инспекцию, но сам её не выполняет.

---

## 3. Жизненный цикл инспекции (step-by-step)

```
                ┌─────────────────────────────────────────────────┐
                │  Состояния inspection_jobs.status:              │
                │   offered → claimed → inspecting → done         │
                └─────────────────────────────────────────────────┘

  1. POST /api/inspections/{jobId}/start
     ─────────────────────────────────────────
     • Создаётся inspection_reports_v2 (status=draft)
     • Копируется 60 пунктов со status='pending'
     • Timeline: inspection.started

  2. Инспектор обходит каждый пункт:
     ───────────────────────────────
     a) Тапает «Photo» (если требуется)
        → /inspector/capture/{context}
        → expo-camera + гайдед-overlay
        → on-device проверка качества
        → POST /api/inspections/{jobId}/media
        → (если ctx ∈ {vin, odometer}) → автоматический OCR
        → POST .../media/{mid}/ocr/confirm (accept|correct)
     b) Выбирает статус: OK / Warning / Critical / N/A
        → PATCH /api/inspections/{jobId}/sections/{sid}/items/{iid}
     c) Опционально: пишет note (до 2000 символов)

  3. (опционально) GET /api/inspections/{jobId}/evidence-gaps
     ───────────────────────────────────────────────────────
     Возвращает per-item gap-анализ перед submit

  4. POST /api/inspections/{jobId}/submit [?override=true]
     ────────────────────────────────────────────────────
     • Валидация: ни один пункт не должен быть 'pending'
     • HARD gaps > 0 (VIN/odo/reg) → 422, никогда не overridable
     • SOFT gaps > 0 без override=true → 422
     • _compute_summary() → score 0-10 + recommendation
     • inspection_jobs.status → 'done'
     • Mirror в legacy inspection_reports
     • Timeline: report.submitted

  5. Клиент и админ читают:
     ──────────────────────
     • GET /api/inspections/{jobId}/customer-view  (JSON)
     • GET /api/inspections/{jobId}/report.pdf?lang=ru|de|en
```

---

## 4. Шаблон 60 пунктов — что именно проверяется

Канонический шаблон зафиксирован в `backend/app/inspections/v2.py` (строки 74-170) и доступен публично через `GET /api/inspections/template`.

| # | Секция | Кол-во пунктов | С обязательным фото |
|:-:|---|:-:|:-:|
| 1 | **Exterior** (кузов) | 11 | 6 |
| 2 | **Interior** (салон) | 9 | 4 |
| 3 | **Engine** (двигатель) | 10 | 5 |
| 4 | **Suspension & Brakes** (подвеска и тормоза) | 9 | 5 |
| 5 | **Diagnostics** (диагностика) | 6 | 3 |
| 6 | **Test Drive** (тест-драйв) | 8 | 0 |
| 7 | **Documents** (документы) | 7 | 4 (из них **3 hard**) |
| | **ИТОГО** | **60** | **27** |

### 4.1. Exterior (Кузов) — 11 пунктов

| # | Пункт | 📷 Фото | Контекст |
|:-:|---|:-:|---|
| 1 | Body panel alignment & gaps (зазоры панелей кузова) | ✅ | damage |
| 2 | Paint thickness uniform (равномерная толщина краски) | ✅ | exterior |
| 3 | No rust / corrosion (нет ржавчины) | — | damage |
| 4 | Windshield & windows (лобовое и стёкла) | — | exterior |
| 5 | Headlights / taillights work (работают фары) | — | exterior |
| 6 | Mirrors intact (целые зеркала) | — | exterior |
| 7 | Wheels / rims visual (диски визуально) | ✅ | exterior |
| 8 | No accident traces (нет следов аварии) | ✅ | damage |
| 9 | Door & window seals intact (уплотнители) | — | exterior |
| 10 | License plates intact & legal (номера читаемы) | ✅ | exterior |
| 11 | Undercarriage visual check (днище) | ✅ | damage |

### 4.2. Interior (Салон) — 9 пунктов

| # | Пункт | 📷 Фото | Контекст |
|:-:|---|:-:|---|
| 1 | Seats wear & function (износ сидений) | ✅ | interior |
| 2 | Upholstery condition (обивка) | — | interior |
| 3 | Dashboard intact (приборная панель целая) | ✅ | interior |
| 4 | Electronics (windows, locks, AC, infotainment) | — | interior |
| 5 | No abnormal smell (нет посторонних запахов) | — | interior |
| 6 | No dashboard warning lights (нет горящих ошибок) | ✅ | interior |
| 7 | Airbag system indicator OK (индикатор подушек) | ✅ | interior |
| 8 | HVAC / AC heating & cooling OK | — | interior |
| 9 | Seatbelts retract & lock (ремни работают) | — | interior |

### 4.3. Engine (Двигатель) — 10 пунктов

| # | Пункт | 📷 Фото | Контекст |
|:-:|---|:-:|---|
| 1 | Engine bay clean & dry (подкапотное чистое) | ✅ | engine |
| 2 | No oil leaks (нет течей масла) | ✅ | engine |
| 3 | No coolant leaks (нет течей антифриза) | ✅ | engine |
| 4 | Fluids at proper level (уровни жидкостей) | — | engine |
| 5 | Cold start clean (холодный пуск без дыма) | ✅ | engine |
| 6 | No abnormal noises (нет посторонних звуков) | — | engine |
| 7 | Belts & hoses condition (ремни и шланги) | — | engine |
| 8 | Air filter condition (воздушный фильтр) | — | engine |
| 9 | Exhaust smoke (дым из выхлопа на хх и в газе) | ✅ | engine |
| 10 | Engine mounts intact (опоры двигателя) | — | engine |

### 4.4. Suspension & Brakes (Подвеска и тормоза) — 9 пунктов

| # | Пункт | 📷 Фото | Контекст |
|:-:|---|:-:|---|
| 1 | Shock absorbers OK (амортизаторы) | — | general |
| 2 | Steering response (отклик руля) | — | general |
| 3 | Brake discs condition (тормозные диски) | ✅ | general |
| 4 | Brake pads thickness (толщина колодок) | ✅ | general |
| 5 | Tires tread depth (глубина протектора) | ✅ | tire |
| 6 | Tires age & wear pattern (возраст и износ шин) | ✅ | tire |
| 7 | Parking brake holds (ручник держит) | — | general |
| 8 | Wheel bearings (no play/noise) (подшипники) | — | general |
| 9 | No ABS / ESP warning (нет ошибок ABS/ESP) | ✅ | interior |

### 4.5. Diagnostics (Диагностика) — 6 пунктов

| # | Пункт | 📷 Фото | Контекст |
|:-:|---|:-:|---|
| 1 | OBD-II fault codes (коды ошибок OBD-II) | ✅ | obd |
| 2 | Battery health / voltage (АКБ — здоровье и напряжение) | ✅ | general |
| 3 | Mileage consistent (no rollback) (пробег не скручен) | — | odometer |
| 4 | No suspicious ECU resets (нет подозрительных сбросов ECU) | — | obd |
| 5 | Emission readiness monitors OK (мониторы готовы) | ✅ | obd |
| 6 | Key fob / remote works (брелок работает) | — | general |

### 4.6. Test Drive (Тест-драйв) — 8 пунктов

| # | Пункт | 📷 Фото | Контекст |
|:-:|---|:-:|---|
| 1 | Gearbox smooth (all gears) (КПП на всех передачах) | — | general |
| 2 | Acceleration normal (нормальное ускорение) | — | general |
| 3 | Braking even & predictable (торможение ровное) | — | general |
| 4 | No vibrations at speed (нет вибраций на скорости) | — | general |
| 5 | No steering pull (не уводит руль) | — | general |
| 6 | Cruise control engages (круиз включается) | — | general |
| 7 | Parking sensors / camera work (парктроник, камера) | — | general |
| 8 | AC keeps cold under load (кондиционер под нагрузкой) | — | general |

> ⚠️ Test Drive — **единственная секция без обязательных фото**. Это субъективная оценка инспектора. См. также раздел [«Что НЕ работает»](#11-что-работает--что-не-работает).

### 4.7. Documents (Документы) — 7 пунктов

| # | Пункт | 📷 Фото | Контекст | Hard-enforce |
|:-:|---|:-:|---|:-:|
| 1 | VIN matches registration (VIN совпадает с СТС) | ✅ | vin | 🔴 **HARD** |
| 2 | Odometer photo (фото одометра) | ✅ | odometer | 🔴 **HARD** |
| 3 | Registration document (регистрационный документ) | ✅ | document | 🔴 **HARD** |
| 4 | Service history present (есть сервисная история) | — | document | — |
| 5 | Reasonable ownership count (разумное число владельцев) | — | document | — |
| 6 | TÜV / MOT inspection valid (тех. осмотр действителен) | ✅ | document | — |
| 7 | No outstanding recalls (нет неустранённых отзывов) | — | document | — |

---

## 5. Камера и фото

**Файл:** `frontend/app/inspector/capture/[context].tsx`
**Библиотеки:** `expo-camera`, `expo-image-manipulator`.

### 5.1. Permission flow

```ts
const [permission, requestPermission] = useCameraPermissions();
useEffect(() => {
  if (!permission) return;
  if (!permission.granted && permission.canAskAgain) requestPermission();
}, [permission]);
```

→ если permission ещё не запрошен — автоматически вызывается системный диалог.
→ если денайнули, но `canAskAgain=true` — показывается экран с кнопкой «Разрешить».
→ ⚠️ если `canAskAgain=false` (двойной денай) — текущая реализация **не предлагает** `Linking.openSettings()`. Это **разрыв со стандартом** `handle_permissions_contract` и в roadmap зафиксировано как P1 fix.

### 5.2. Гайдед-overlay

Форма рамки зависит от контекста:

| context | Форма рамки | Aspect ratio |
|---|---|:-:|
| `vin` | rect | 6.5 : 1 |
| `odometer` | rect | 3.2 : 1 |
| `damage` / `tire` / `interior` / `engine` / `exterior` | square | 1 : 1 или 1.4 : 1 |
| `document` | doc | 1.41 : 1 (A4) |
| `obd` | rect | 2 : 1 |

Сверху — coaching hint («Поместите VIN в рамку, держите ровно, без бликов»), снизу — большая круглая кнопка спуска.

### 5.3. On-device quality heuristics

Сразу после снимка (`takePictureAsync({ quality: 0.7, base64: true })`) запускается deterministic check:

```javascript
sizeKb = base64.length * 0.75 / 1024
if (sizeKb < 60)                → reason: "Фото слишком маленькое, возможно размытое"
if (width < 640 || height < 480) → reason: "Низкое разрешение"

// brightness: средний байт хвоста JPEG после ресайза до 16×16
if (brightness < 50)             → reason: "Слишком темно"
if (brightness > 220)            → reason: "Слишком ярко (блик)"

passed = reasons.length === 0
```

→ Зелёный chip «Качество в норме» или красный «Есть проблемы со снимком».
→ **Не блокирует** — инспектор может «Использовать всё равно».

### 5.4. Передача обратно на родительский экран

Base64 кладётся в `globalThis.__guidedCaptureStash[key]`, обратно через `router.replace` передаётся только ключ (URL не вмещает 3 MB base64). Родитель забирает payload и делает `POST /api/inspections/{jobId}/media`.

---

## 6. OCR — VIN и одометр

**Файл:** `backend/app/inspections/ocr.py`

| Параметр | Значение |
|---|---|
| Провайдер | **Gemini 2.5 Flash** через `emergentintegrations` |
| Триггер | автоматически после upload фото с `capture.context ∈ {vin, odometer}` |
| Запрос | system prompt + base64 изображение |
| Ответ | `{candidate, confidence 0-1, raw}` |
| Валидация VIN | regex ISO 3779: 17 символов, без I/O/Q; OCR-confusables O→0, I→1, Q→0 |
| Валидация одометра | только цифры, sanity 0-1.5M, miles → km (×1.609344) |
| Confirm | `POST /api/inspections/{jobId}/media/{mid}/ocr/confirm` с `{action: accept|correct, value?}` |
| Поведение при ошибке | **silent fail** — не блокирует upload, инспектор вводит вручную |
| Зеркало в отчёт | `report.extractedVin`, `report.extractedMileageKm` (для быстрых reads в PDF и customer-view) |

⚠️ **Текущий статус в нашей среде:** `EMERGENT_LLM_KEY` пока не установлен в `/app/backend/.env` → OCR возвращает `None` и логирует warning `[ocr] EMERGENT_LLM_KEY not set — OCR disabled`. Инспектор вводит VIN и одометр вручную. Fix занимает 5 минут.

---

## 7. Статусы и валидация

### 7.1. Допустимые статусы пункта

```ts
[
  { id: 'ok',       label: 'OK',       tone: 'green'  },
  { id: 'warning',  label: 'Warning',  tone: 'amber'  },
  { id: 'critical', label: 'Critical', tone: 'red'    },
  { id: 'na',       label: 'N/A',     tone: 'gray'   },
]
```

Изначально все 60 пунктов имеют `status='pending'` и НЕ участвуют в скоринге.

### 7.2. Валидация при submit

`_validate_completable()` блокирует submit, если:
- хотя бы один пункт `status='pending'`;
- пункт с `requiredMedia=true` AND `status ∈ {warning, critical}` не имеет ни одной фотографии.

### 7.3. UX-помощник «Mark all OK»

В каждой секции есть кнопка «Mark all OK», которая разом переводит все pending-пункты в OK. Используется когда инспектор реально не нашёл проблем — экономит тапы.

---

## 8. Скоринг и рекомендация

`_compute_summary()` в `v2.py:308`:

```python
score = 10.0
for it in all_items:
    if it.status == 'critical':
        score -= 2.0
        criticals.append(...)
    elif it.status == 'warning':
        score -= 0.4
        warnings.append(...)
    elif it.status == 'ok':
        good_points.append(it.label)
    # 'na' и 'pending' игнорируются

score = max(0.0, min(10.0, round(score, 1)))

if criticals:           recommendation = 'avoid'
elif score >= 8.0:      recommendation = 'buy'
elif score >= 5.0:      recommendation = 'buy_with_caution'
else:                   recommendation = 'avoid'
```

### 8.1. Заголовки для клиента (по-русски)

- `avoid` → **«Мы не рекомендуем покупку»**
- `buy_with_caution` → **«Покупка возможна, но с торгом и осторожностью»**
- `buy` → **«Серьёзных проблем не выявлено — авто можно покупать»**

### 8.2. Интерпретация по секциям

| Секция | При наличии critical | При наличии только warning |
|---|---|---|
| Exterior | «Обнаружены серьёзные дефекты кузова или следы аварии» | «На кузове есть дефекты, требующие внимания» |
| Interior | «Найдены критичные проблемы в салоне или электронике» | «В салоне есть моменты, требующие внимания» |
| Engine | «Обнаружены критические проблемы двигателя» | «У двигателя есть моменты, требующие внимания» |
| Suspension & Brakes | «Критические проблемы подвески или тормозов» | «Подвеска или тормоза требуют внимания» |
| Diagnostics | «Найдены ошибки диагностики или признаки скрученного пробега» | «Диагностика выявила моменты для внимания» |
| Test Drive | «Серьёзные проблемы выявились при тест-драйве» | «Тест-драйв выявил моменты для внимания» |
| Documents | «Проблемы с документами или историей авто» | «Документы требуют уточнения» |

---

## 9. Evidence-gap enforcement (UX-4C)

`_compute_evidence_gaps()` проверяет каждое media-вложение на соответствие ожидаемому контексту.

| Severity | Когда возникает | Что делает |
|---|---|---|
| `ok` | фото есть и его `captureContext` совпадает с ожидаемым (или контекст не требуется) | проходит |
| `soft_missing` | `requiredMedia=true`, но фото нет вообще | блокирует submit; **`?override=true` разрешён** |
| `soft_mismatch` | фото есть, но контекст не соответствует (например, для damage загрузили interior) | блокирует submit; override разрешён |
| `hard_missing` | один из `{vin_match, odometer_photo, registration_doc}` без правильного фото | **БЛОКИРУЕТ НАВСЕГДА; override бессилен** |

При override система пишет в timeline событие `evidence.gaps_overridden` — это audit-trail для будущих диспутов.

---

## 10. Скриншоты на реальном фронте

> Все скриншоты сделаны в нашем preview-окружении 2026-06-01 после `seed_inspector.py` + `seed_inspector_jobs.py` + `POST /api/inspections/{jobId}/start`.

### 10.1. Логин инспектора

`inspector@autoservice.com` / `Inspector123!`

![Login](screenshots/00_login.jpg)

### 10.2. Список заявок инспектора `/inspector/jobs`

Вкладка «Mine» — 2 активных job'а: Audi A4 (`ACCEPTED`) и VW Golf 7 (`INSPECTING`).

![Inspector jobs](screenshots/01_inspector_jobs.jpg)

### 10.3. Общий экран инспекции `/inspector/inspection/{jobId}`

- **Progress bar**: 0 / 60 · 0%
- **3 required evidence** (красная плашка) — hard-enforced
- **24 evidence pending** (жёлтая плашка) — soft
- **Activity feed** (Inspection started)
- **7 секций** с pill-badge'ами: ⓘ N для soft pending, ⛔ N для hard
- **Submit** заблокирован: «Finish the inspection first»

![Inspection overview](screenshots/02_inspection_overview.jpg)

### 10.4. Секция Exterior — 11 пунктов

«11 pending · 0/11 done» + кнопка «Mark all OK».
Для каждого пункта: REQ-бейдж (если требуется фото) → «Expected evidence: damage/exterior» → 4 кнопки **OK / Warning / Critical / N/A** → поле Note (optional) → кнопка **Photo**.

![Exterior section](screenshots/04_section_exterior.jpg)

### 10.5. Секция Interior — 9 пунктов

![Interior section](screenshots/05_section_interior.jpg)

### 10.6. Секция Engine — 10 пунктов

![Engine section](screenshots/06_section_engine.jpg)

### 10.7. Секция Suspension & Brakes — 9 пунктов

![Suspension & Brakes section](screenshots/07_section_suspension.jpg)

### 10.8. Секция Diagnostics — 6 пунктов

OBD-II коды ошибок, состояние АКБ, mileage rollback и т.д. Большинство пунктов с REQ-фото.

![Diagnostics section](screenshots/08_section_diagnostics.jpg)

### 10.9. Секция Test Drive — 8 пунктов

Заметьте: **нет REQ-бейджей**, нет «Expected evidence». Только субъективная оценка.

![Test Drive section](screenshots/09_section_test_drive.jpg)

### 10.10. Секция Documents — 7 пунктов

Три верхних пункта (`VIN matches registration`, `Odometer photo`, `Registration document`) — **HARD-ENFORCED**.

![Documents section](screenshots/10_section_documents.jpg)

### 10.11. Запрос разрешения камеры `/inspector/capture/vin`

Тёмный экран, иконка камеры, «Camera access required», кнопки **Allow / Cancel**.

![Camera permission](screenshots/11_capture_vin_permission.jpg)

> После разрешения экран превращается в live camera preview с overlay-рамкой (rect 6.5:1 для VIN), coaching hint сверху и большой круглой кнопкой спуска снизу. На web preview эта часть не рендерится (нет реальной камеры).

### 10.12. Аналитика инспектора `/inspector/analytics`

5-метричный funnel (Requests received → Opened → Started bids → Submitted bids → Completed jobs) + Patterns + Report quality (Submitted/Approved/Rejected/Avg duration).

![Inspector analytics](screenshots/13_analytics.jpg)

---

## 11. Что РАБОТАЕТ / Что НЕ работает

### ✅ Работает (verified в preview)

- `GET /api/inspections/template` → 200, 7 секций / 60 пунктов
- Полный CRUD цикл: start → patch item → upload media → submit
- Auth gating через `require_capability_v2('inspect')`
- Камера: `expo-camera` установлена, гайдед-overlay реализован, on-device quality heuristics работают
- Hard-enforcement VIN/odometer/registration
- Soft override через `?override=true` + аудит timeline
- Скоринг 10→0 → buy / buy_with_caution / avoid
- PDF generation (6 ассертов проходят, photo grid ≤4 на пункт, 36mm миниатюры, лимит 10 MB)
- Mirror в legacy `inspection_reports` (старые customer flows не сломаются)
- `inspection_jobs.status → done` на submit
- Customer-view и PDF используют единый `_shape_customer_payload` (one source of truth)
- 3-language i18n PDF (ru / de / en)

### ⚠️ Не работает или неполно

1. **OCR отключён** — `EMERGENT_LLM_KEY` не установлен в pod → инспектор вводит VIN и одометр руками. Fix: добавить ключ в `/app/backend/.env`.
2. **Permission flow без Linking.openSettings()** — если пользователь дважды денайнул камеру, нет fallback'а в системные настройки.
3. **Test Drive — только субъективно** — 8 пунктов без requiredMedia, нет GPS-трека, нет видео. Инспектор формально может проставить «OK» не выходя из дома.
4. **Нет видео walk-around / 360°** — только статичные фото.
5. **Quality heuristics — наивные** — brightness через «средний байт хвоста JPEG entropy» (не настоящая luminance). Blur detection (variance of Laplacian) не реализован, хотя поле `blurScore` в API есть.
6. **`_SECTION_PHRASES` только на русском** — EN/DE customer-view получают русские строки в headline (это TODO в `I18N_MIGRATION_PROGRESS.md`).
7. **Один шаблон на все авто** — EV, гибрид, мото получают тот же `SECTIONS_TEMPLATE`. Инспектор ставит `na` на нерелевантные пункты.
8. **Нет time-window / geo-fence антифрод-валидации** — `capture.lat/lng` сохраняется, но не сверяется с адресом booking. `capturedAt` сохраняется, но нет правила «все фото в пределах одного 90-минутного окна».

---

## 12. API-эндпоинты

| Метод | URL | Назначение |
|---|---|---|
| GET | `/api/inspections/template` | Канонический шаблон 60 пунктов (public read) |
| POST | `/api/inspections/{jobId}/start` | Создать draft (idempotent) |
| GET | `/api/inspections/{jobId}/report` | Прочитать текущий draft / submitted |
| PATCH | `/api/inspections/{jobId}/sections/{sid}/items/{iid}` | Обновить статус / note / media пункта |
| POST | `/api/inspections/{jobId}/media` | Загрузить base64-фото + capture metadata + триггер OCR |
| GET | `/api/inspections/{jobId}/media/{mid}` | Прочитать конкретное фото |
| POST | `/api/inspections/{jobId}/media/{mid}/ocr/confirm` | Подтвердить или скорректировать OCR-кандидата |
| GET | `/api/inspections/{jobId}/evidence-gaps` | Pre-submit gap-анализ |
| POST | `/api/inspections/{jobId}/submit?override=true` | Финализировать draft → submitted |
| GET | `/api/inspections/{jobId}/customer-view` | Customer-shape JSON (drops pending, severity rollup) |
| GET | `/api/inspections/{jobId}/report.pdf?lang=ru\|de\|en` | Скачать PDF-отчёт с photo grid |
| GET | `/api/inspections/{jobId}/correlations` | Listing↔Evidence cross-check (admin-only) |

---

## 13. Структурная диаграмма

```
┌───────────────────────────────────────────────────────────────────┐
│                     INSPECTOR MOBILE (Expo)                        │
│                                                                    │
│  /inspector/jobs              → список заявок (Mine / Available)  │
│       ↓ tap card                                                  │
│  /inspector/inspection/[jobId] → главный экран с 7 секциями       │
│       ↓ tap section                                               │
│       внутри: 60 чек-пунктов с 4 статусами + фото                 │
│       ↓ tap "Photo" на пункте                                     │
│  /inspector/capture/[context] → гайдед-камера (expo-camera)       │
│       ↓ takePictureAsync                                          │
│       ↓ on-device quality check                                   │
│       ↓ globalThis.__guidedCaptureStash[key] = base64             │
│       ↓ router.replace back                                       │
│  [jobId].tsx подхватывает captureKey → upload                     │
└───────────────────────────────────────────────────────────────────┘
                                  ↓ HTTPS + JWT
┌───────────────────────────────────────────────────────────────────┐
│                     BACKEND (FastAPI :8001)                        │
│                                                                    │
│   POST /api/inspections/{jobId}/media                              │
│       ↓ insert inspection_media (base64, capture, sha256)         │
│       ↓ link → inspection_reports_v2.sections[].items[].media[]    │
│       ↓ если ctx ∈ {vin, odometer} → run_ocr() [Gemini 2.5 Flash] │
│       ↓ emit timeline event: media.uploaded.<ctx>                 │
│                                                                    │
│   POST /api/inspections/{jobId}/submit                             │
│       ↓ _validate_completable()                                    │
│       ↓ _compute_evidence_gaps() → hard/soft                       │
│       ↓ _compute_summary() → score + recommendation                │
│       ↓ status → submitted, jobs.status → done                     │
│       ↓ mirror в legacy inspection_reports                         │
│                                                                    │
│   MongoDB collections:                                             │
│     inspection_jobs        — состояние job'а                       │
│     inspection_reports_v2  — draft / submitted с 60 пунктами       │
│     inspection_media       — base64 + sha256 + ocr + capture       │
│     inspection_timeline    — audit trail                           │
│     inspection_correlations — listing↔evidence cross-check         │
│     inspection_reports     — legacy mirror                         │
└───────────────────────────────────────────────────────────────────┘
                                  ↓
┌───────────────────────────────────────────────────────────────────┐
│                     CUSTOMER MOBILE / WEB                          │
│   GET /api/inspections/{jobId}/customer-view  → JSON               │
│   GET /api/inspections/{jobId}/report.pdf     → PDF (ru/de/en)     │
└───────────────────────────────────────────────────────────────────┘
```

---

## 14. Ссылки на исходники

| Что | Файл |
|---|---|
| Канонический шаблон 60 пунктов | `backend/app/inspections/v2.py` (строки 74-170) |
| Скоринг + рекомендация | `backend/app/inspections/v2.py` `_compute_summary()` |
| Evidence-gap enforcement | `backend/app/inspections/v2.py` `_compute_evidence_gaps()` |
| OCR (VIN + одометр) | `backend/app/inspections/ocr.py` |
| Timeline + provenance + suspicion | `backend/app/inspections/timeline.py` |
| Listing ↔ evidence correlation | `backend/app/inspections/correlation.py` |
| PDF rendering | `backend/app/inspections/pdf.py` |
| Гайдед-камера | `frontend/app/inspector/capture/[context].tsx` |
| Главный экран инспекции | `frontend/app/inspector/inspection/[jobId].tsx` |
| Аналитика инспектора | `frontend/app/inspector/analytics.tsx` |

---

_Документ актуален на 2026-06-01. При изменении шаблона или скоринга обновлять секции 4, 7, 8 и пересобирать скриншоты._
