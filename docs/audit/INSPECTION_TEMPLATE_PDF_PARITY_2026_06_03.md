# Inspection Template — AutoKaufCheck Parity Audit

> Сравнение нашего checklist с немецким AutoKaufCheck PDF и план расширения.
> Дата: 2026-06-03 · Spec versions: v2 (UX-3A → UX-3B)

---

## Резюме (Executive)

**До дополнения**: 7 секций / 60 пунктов, всё в формате `status_note` (ok/warning/critical + заметка + фото).

**После дополнения**: **9 секций / 74 пункта**, из них **17 типизированных** (panel_map / per_corner / fluid_level / date / number / bool / enum / text). Старые `status_note` пункты сохранены, ничего не удалено.

**Что AutoKaufCheck (PDF) даёт лучше нас** (всё закрыто):
- Vehicle info секция (FIN, Erstzulassung, ключи, HU-дата, реимпорт) ✅
- Замеры ЛКП по 12 панелям (Lackwerte µm) ✅
- Уровни жидкостей × 4 фluida × Min/Mitte/Max ✅
- Шины × 4 угла × DOT + Profil% ✅
- Тормоза × 4 угла × % ✅
- 3-уровневая шкала состояния салона/кузова ✅
- Differential + Kupplung ✅
- Sonstige Mängel + Zusatzinformationen ✅

**Что у нас лучше PDF** (сохранено):
- `airbags_indicator`, `mileage_consistent` (rollback detection), `recall_check`, `emissions_ready`, `engine_mounts`, `wheel_bearings`, `cruise_control`, `parking_sensors`, `ecu_resets`, `key_remote`, `abs_esp_warn`, `obd_codes` — ничего из этого в PDF нет
- `requiredMedia` flag + `captureContext` per item — PDF полагается на subjektive Bewertung
- Деривация статуса из value (ok/warning/critical автоматически) — PDF без скоринга
- 4 разных severity (ok/warning/critical/na) — PDF только qualitative tags
- Hard enforcement для vin_match/odometer/registration — PDF без enforcement

---

## Что добавлено

### Новая секция `vehicle_info` (6 пунктов)

| Item ID | inputType | Назначение | Из PDF |
|---|---|---|---|
| `first_registration` | `date` | Erstzulassung (TT/MM/JJJJ) | ✓ |
| `keys_count` | `number` (0..6, requiredMedia) | Anzahl Schlüssel | ✓ |
| `last_service_date` | `date` | Wann letztes Service | ✓ |
| `hu_due_date` | `date` | HU fällig am | ✓ |
| `reimport_flag` | `bool` | Reimportfahrzeug | ✓ |
| `serviceheft_photo` | `status_note` + requiredMedia | Photo of service booklet | ✓ |

### Расширения существующих секций

| Section | Item | inputType | Что нового |
|---|---|---|---|
| exterior | `paint_thickness` | `panel_map` | 12 точек µm (Dach, Motorhaube, Heckklappe, 4 двери, 2 крыла, 2 четверти, кофр). Auto-warning при >250µm |
| exterior | `exterior_condition_rating` | `enum` 3-level | Einwandfrei / Leicht / Stark beansprucht (auto-derives status) |
| exterior | `damage_map_notes` | `text` | Локации и серьёзность повреждений (свободный текст) |
| interior | `interior_condition_rating` | `enum` 3-level | Zustand Innenraum (auto-derives status) |
| engine | `fluids_level` | `fluid_level` | 4 жидкости (oil, brake, coolant, hydraulic) × min/mid/max. Auto-warning при min |
| engine | `clutch_check` | `status_note` (новый) | Kupplung — отдельная проверка |
| engine | `differential_check` | `status_note` (новый) | Differential — отдельная проверка |
| suspension | `brake_pads` | `per_corner` | FL/FR/RL/RR × pad% (warn <30%, critical <15%) |
| suspension | `tires_tread` | `per_corner` | FL/FR/RL/RR × tread% (warn <30%, critical <15%) |
| suspension | `tires_age` | `per_corner` | FL/FR/RL/RR × DOT-code (warn 6+ лет, critical 10+ лет) |
| test_drive | `test_drive_done` | `bool` (новый) | Probefahrt gemacht? (явный bool вместо предположения) |

### Новая секция `additional_notes` (2 пункта)

| Item ID | inputType | Назначение | Из PDF |
|---|---|---|---|
| `other_technical_defects` | `text` (multiline) | Sonstige technische Mängel | ✓ |
| `additional_info` | `text` (multiline) | Zusatzinformationen | ✓ |

---

## Схема value/inputType/inputSpec (UX-3B)

Каждый item в state получает 3 дополнительных поля (backward-compatible — старые reports работают без них):

```jsonc
{
  "id": "paint_thickness",
  "label": "Paint thickness per panel (Lackwerte µm)",
  "status": "warning",                  // auto-derived OR inspector override
  "note": null,
  "media": ["uuid1", "uuid2"],
  "requiredMedia": true,
  "captureContext": "exterior",
  "inputType": "panel_map",              // ← NEW
  "inputSpec": {                         // ← NEW
    "unit": "µm",
    "panels": [{"id": "roof", "label": "Dach"}, ...],
    "expected_range": [80, 200],
    "warn_above": 250
  },
  "value": {                             // ← NEW (polymorphic per inputType)
    "roof": 110,
    "hood": 280,           // ← triggers warning
    "door_fl": 130
  }
}
```

### Соответствие inputType ↔ value shape

| inputType | value shape | Auto-status logic |
|---|---|---|
| `status_note` | (используется `status` + `note`) | manual |
| `text` | `"some string"` | `ok` если non-empty |
| `date` | `"YYYY-MM-DD"` | `ok` если задано |
| `number` | `42` | `ok` если задано |
| `bool` | `true/false` | `ok` если задано |
| `enum` | `"option_id"` | `perfect→ok`, `lightly_used→warning`, `heavily_used→critical` |
| `panel_map` | `{panelId: µm_value, ...}` | any value > `warn_above` → `warning` |
| `per_corner` | `{fl: {field: val}, fr: ..., rl: ..., rr: ...}` | any < `critical_below` → `critical`; any < `warn_below` → `warning` |
| `fluid_level` | `{fluidId: "min"\|"mid"\|"max", ...}` | any `"min"` → `warning` |

**Override**: инспектор всегда может выставить `status` вручную через PATCH — auto-derive срабатывает только когда `status="pending"`.

---

## API

### GET `/api/inspections/template` → расширенный template

Возвращает 9 секций × 74 пункта, в каждом пункте опционально `inputType` + `inputSpec`.

### PATCH `/api/inspections/{jobId}/sections/{sectionId}/items/{itemId}`

Body (расширенное):
```jsonc
{
  "status": "ok|warning|critical|na|pending",  // optional, manual override
  "note": "free text",                          // optional
  "addMediaIds": ["uuid", ...],
  "removeMediaIds": ["uuid", ...],
  "value": <polymorphic>                        // NEW — см. таблицу выше
}
```

Если `value` задан и `status=pending`, статус выводится автоматически через `_derive_status_from_value()`.

---

## Unit-тесты автостатуса (12/12 ✓)

| Input | Expected | Got |
|---|---|---|
| panel_map с любой панелью >250µm | warning | ✓ warning |
| panel_map всё в норме | ok | ✓ ok |
| per_corner с одним углом <30% (tread) | warning | ✓ warning |
| per_corner с одним углом <15% (tread) | critical | ✓ critical |
| fluid_level с одной жидкостью=min | warning | ✓ warning |
| fluid_level всё >=mid | ok | ✓ ok |
| enum=perfect | ok | ✓ ok |
| enum=lightly_used | warning | ✓ warning |
| enum=heavily_used | critical | ✓ critical |
| date присвоен | ok | ✓ ok |
| bool=true | ok | ✓ ok |
| text non-empty | ok | ✓ ok |

## E2E тесты (5/5 ✓)

Через `PATCH /api/inspections/{jobId}/sections/...` под inspector token:

| Test | inputType | Value | Expected status | Actual |
|---|---|---|---|---|
| Lackwerte: hood=280µm | panel_map | `{roof:110, hood:280, door_fl:130, tailgate:150}` | warning | ✓ warning |
| Tires: RL=10% | per_corner | `{fl:{tread_pct:45}, fr:{tread_pct:40}, rl:{tread_pct:10}, rr:{tread_pct:50}}` | critical | ✓ critical |
| Fluids: coolant=min | fluid_level | `{engine_oil:"max", brake_fluid:"mid", coolant:"min", hydraulic:"mid"}` | warning | ✓ warning |
| Interior: heavily_used | enum | `"heavily_used"` | critical | ✓ critical |
| HU date | date | `"2026-09-15"` | ok | ✓ ok |

---

## Что осталось сделать (followups)

| # | Где | Что |
|---|---|---|
| 1 | Frontend (`/app/frontend/app/inspector/*` + `/app/web-app/src/pages/inspector/*`) | Реализовать React Native / React компоненты для рендеринга новых `inputType`. Backend готов и работает — это чисто UI задача. Гайд: см. `Соответствие inputType ↔ value shape` выше |
| 2 | `backend/app/inspections/pdf.py` (ReportLab) | Добавить блоки для отображения typed values в PDF-отчёте (таблица 12 панелей, таблица 4 углов и т.д.). Сейчас рендерит только `status_note`. |
| 3 | `_validate_completable()` | Опционально требовать `value` для типизированных item при submit (сейчас требуем только `status != pending`, auto-derive ставит ok если value задан). |
| 4 | i18n keys | Лейблы немецкие+английские встроены в `label`. Если нужен RU/DE/EN — вынести в i18n bundle и менять рантайм. |
| 5 | DOT-code parser | inputSpec для tires_age задаёт `format: "DOT WWYY"`. Опционально парсить и проверять age против `warn_age_years`/`critical_age_years`. Сейчас value хранится как сырая строка. |
| 6 | HU date proximity check | `hu_due_date` сейчас `ok` если задана. Можно усилить: critical если в прошлом, warning если <30 дней. |

---

## Backward compatibility

✅ **Старые reports в DB** (v1, без `inputType`) продолжают работать — `_derive_status_from_value` возвращает `None` для items без `inputType`, схема через `_new_template()` всегда добавляет новые поля только если они есть в шаблоне.

✅ **API contract** не сломан — все старые поля сохранены, новые опциональны.

✅ **Scoring** (`_compute_summary`) не изменён — он по-прежнему работает на `status`. Auto-derive просто заполняет `status` из `value`, дальше всё как раньше: critical -2.0, warning -0.4 от 10.0.

---

## Файлы изменены

- `/app/backend/app/inspections/v2.py` — `SECTIONS_TEMPLATE` расширен, `_new_template()` пропускает inputType/inputSpec/value, `ItemUpdateBody` принимает `value`, `update_item` записывает `value` и вызывает `_derive_status_from_value()`, новая helper-функция `_derive_status_from_value()`

## Файлы не изменены (но связанные)

- `/app/backend/app/inspections/pdf.py` — PDF generator (TODO)
- `/app/backend/app/inspections/timeline.py` — события (работают как раньше, payload теперь может содержать `value`)
- `/app/frontend/app/inspector/*` — UI (TODO для рендеринга новых типов)
- `/app/web-app/src/pages/inspector/*` — Vite UI (TODO)
