# Search Experts — Документация

Единый источник правды для платформы Search Experts (A|SEARCH). Все, что нужно для onboarding'а, планирования и закрытия задач — здесь.

## Структура

| Раздел | Файл | Назначение |
|---|---|---|
| 🗺️ **Master Roadmap** | [`ROADMAP.md`](./ROADMAP.md) | Все волны (Wave Ε → Ι), их приоритет, зависимости, DoD |
| 🩺 **Текущий аудит** | [`audit-status.md`](./audit-status.md) | Что работает, что деградирует, где обрывы между Expo / web / admin |
| 🏗️ **Архитектура** | [`architecture.md`](./architecture.md) | Карта 4 поверхностей, backend domain map, БД, integration map |
| 📦 **Q1 retro** | [`q1/`](./q1/) | Исторические отчёты (01_architecture, 02-03 month audits, project overview) |
| 🌊 **Per-wave specs** | [`roadmap/`](./roadmap/) | По одному файлу на волну: tasks, файлы, endpoints, QA |

## Per-wave файлы

| Волна | Файл | Тема |
|---|---|---|
| **Ε (Epsilon)** | [`roadmap/wave-epsilon-customer-flows.md`](./roadmap/wave-epsilon-customer-flows.md) | Web parity для customer journey (P0): my-requests, disputes, auto-import, 2FA |
| **Ζ (Zeta)** | [`roadmap/wave-zeta-admin-oversight.md`](./roadmap/wave-zeta-admin-oversight.md) | Admin parity (P0): auto-import ops, Stripe matrix, vehicles, bid-trail |
| **Η (Eta)** | [`roadmap/wave-eta-trust-retention.md`](./roadmap/wave-eta-trust-retention.md) | Trust + retention: reviews moderation, referrals, push broadcast, cognition |
| **Θ (Theta)** | [`roadmap/wave-theta-i18n-ux.md`](./roadmap/wave-theta-i18n-ux.md) | Inspector funnel, vehicles watchlist UI, chat deep-link, i18n polish |
| **Ι (Iota)** | [`roadmap/wave-iota-production-hardening.md`](./roadmap/wave-iota-production-hardening.md) | Production: Redis, Stripe live, JWT rotation, backup cron, monitoring |

## Как пользоваться

1. **Стартовать новую волну** — открыть соответствующий `wave-*.md`, читать сверху вниз: Goal → Tasks → Files → Endpoints → DoD.
2. **Отметить выполнение** — поставить `✅` в `Status` колонке таблицы tasks. Когда **все tasks ✅** и **DoD пройден** — обновить статус волны в [`ROADMAP.md`](./ROADMAP.md).
3. **При появлении новых требований** — добавить task в текущую волну (если касается её темы) или открыть новый файл `roadmap/wave-{name}.md` и зарегистрировать в `ROADMAP.md`.
4. **Перед deploy** — обязательно прогнать чек-лист из [`roadmap/wave-iota-production-hardening.md`](./roadmap/wave-iota-production-hardening.md).

## Push в GitHub

Используйте кнопку **«Save to GitHub»** в правом верхнем углу Emergent UI. Это безопасно сохраняет `/app/docs/*` в репозиторий вместе с кодом. Не используйте `git push` напрямую — он сломает синхронизацию платформы.

## Соглашения

- **Тесты обязательны** перед закрытием task'а: либо `testing_agent` (для key features), либо curl/screenshot (для минорки).
- **Все API-роуты** — с префиксом `/api`. Если нужен новый endpoint — добавьте сначала в `architecture.md`, потом реализуйте.
- **MongoDB**: исключайте `_id` из ответов, используйте `datetime.now(timezone.utc)`, никогда не `datetime.utcnow()`.
- **Frontend**: web-app использует React + Vite + Tailwind, Expo использует React Native + expo-router. Не смешивайте импорты между ними.
- **Тестовые учётки**: [`/app/memory/test_credentials.md`](../memory/test_credentials.md).
