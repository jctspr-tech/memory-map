# Публичный выпуск и CI/CD, 13 декабря 2026

Статус: **выпуск выполняется, HTTPS еще не принят**. Cloudflare Pages Free, GitHub Actions, Stadia Free и замена email прямо подтверждены пользователем. Создан [публичный репозиторий](https://github.com/jctspr-tech/memory-map); app/успешный Actions run/deployed SHA еще не получены. Страницы Cloudflare и Stadia требуют пользовательского входа. Исходная история сохранена в исключенном локальном bundle; публичный корень b438fc7ce93b4a2bbec663525884d93d3802ba64 содержит то же дерево с noreply и исходными временами. Новые commits группируют реальные накопленные изменения; промежуточные commits не объявляются отдельно принятыми. Нижние пункты ожидания выбора описывают предыдущую подготовку. [Санитизированные результаты](public-release-results-2026-12-13.json). Не использовать этот отчет как подтверждение публичной приемки.

## Предложенные бесплатные площадки

- GitHub: авторизованный личный аккаунт `jctspr-tech`, планируемый публичный репозиторий `memory-map`; в проверенном списке его еще нет. Стандартные runner в публичном репозитории бесплатны. Предусмотрен `ubuntu-24.04`, без larger runner, кеша и платных дополнений; artifact хранится один день. [Billing](https://docs.github.com/en/actions/concepts/billing-and-usage).
- Cloudflare Pages Free: предложен Direct Upload готового проверенного `dist`, без отдельного Git-autodeploy. До 20 000 файлов, 25 MiB на файл; текущий artifact содержит пять файлов плюс manifest. Создание/вход/план/лимиты конкретного аккаунта еще не проверены. [Limits](https://developers.cloudflare.com/pages/platform/limits/), [Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/).
- Stadia Free: 200 000 credits/месяц, стандартные basemaps, без коммерческого использования и дополнительного расхода сверх лимита. Новая регистрация включает 14-дневный trial, затем Free без upgrade; платежное средство не требуется. Нужна доменная авторизация существующей Alidade Smooth Dark, без ключа в bundle. Регистрация еще не согласована и не выполнена. [Pricing](https://stadiamaps.com/pricing/), [domain authentication](https://docs.stadiamaps.com/authentication/#domain-based-authentication).
- Существующий выделенный Supabase Free сохраняется. Другой backend/новые аккаунты/люди/бакеты не создаются.

## Изменения подготовки

`.github/workflows/ci.yml` написан вручную: `npm ci --ignore-scripts` → полный/runtime audit → Node → SQL-static → pinned Chromium headless shell с системными библиотеками → шесть mocked production-browser checks, включая два smoke. Node 24.21.0, Playwright из lockfile 1.66.0; actions закреплены полными SHA официальных v6/v7 tags. PR не получает deploy/live secrets, используется `pull_request`, не `pull_request_target`.

На доверенном `main` после test-job: отдельный `release-artifact` собирает настоящий public config из repo vars ровно один раз, проверяет release.json, запускает mocked browser против готового `dist`, повторно сверяет hashes и сохраняет именно этот artifact. Нужны `VITE_SUPABASE_URL` и `VITE_SUPABASE_ANON_KEY`; privileged key/пароли там запрещены. Workflow пока не запускался. Deploy-job будет добавлен после согласования площадки и доступа.

`e2e/serve.mjs` строит mock/live тестовые сборки в `.e2e-dist`, не перезаписывая release `dist`. `E2E_PREBUILT=1` вообще не запускает сборку. `E2E_PORT=8767` сохраняет dev 8766. `E2E_BASE_URL=https://точный-origin/` требует live и A/B, не запускает локальный сервер. В live добавлены прямые browser B/anon/public-file запросы собственного A-фото; новые live-пробы пока не выполнялись. Safe reporter, отсутствие trace/video/screenshots/storageState/error-context сохранены.

`scripts/check-release.mjs` проверяет именно существующий backend, наличие публичного config в JS, отсутствие fake/privileged JWT/ключей/приватных путей/symlinks/source maps и недопустимых файлов; фиксирует commit, sourceDirty, размер и SHA-256 всех файлов. CI запрещает dirty checkout; локальный подготовительный manifest явно помечен sourceDirty=true. Это ограниченная защита состава, не доказательство всей безопасности приложения. Manifest предварительного локального прогона указывает текущий HEAD, но рабочая копия еще не закоммичена, поэтому это не опубликованный commit-artifact.

CORS минимально расширен локально до списка точных HTTPS/loopback origins через `MMP_ALLOWED_ORIGINS` (JSON array), с совместимостью прежнего singular `MMP_ALLOWED_ORIGIN`. Wildcard/пути/credentials/insecure remote origins отвергаются. JWT/Auth/RLS/SQL не ослаблены. Развернутая функция и настройки Supabase пока не менялись.

В документации 87 ссылок на исключенные изображения/три локальных документа заменены явными пометками «локальный архив, не публикуется». Оригиналы документов остаются в исключенном `work/public-release/doc-originals`, сами изображения не удалены/не добавлены в Git. Изменены только ссылки, токены DESIGN/приложение/CSS/Manrope/карта сохранены.

## Выполнено локально

| Проверка | Фактический результат |
| --- | --- |
| Node | 45/45, включая 42 прежних и три новых проверки CORS/release gate |
| SQL-static | PASS: 20 функций, 7 RLS-таблиц, 5 service RPC; только структура |
| Отдельная mock production-сборка | 6/6 PASS, 8767, собственный build+preview `.e2e-dist` |
| Release build с настоящим public config | PASS, пять файлов приложения |
| Prebuilt release browser | 6/6 PASS, 8767, без rebuild, APIs/тайлы mocked |
| Release hash до/после browser | Одинаковый `e3525974c36128b29850aec614c403d439acc4815b5c10ffcbabc8a529e11a4a` |
| Полный/runtime npm audit | 0/0 на момент проверки |
| Git scan | 0 точных известных credentials в 99 кандидатах и 58 уникальных blobs первого коммита; повторить после финальных правок |
| Прежние backend unknown | Не открывались/не изменялись, новых live-мутаций нет |

Разработка проверки CORS первоначально выявила, что URL parser принимает wildcard hostname; добавлен явный запрет `*`. Проверка bundle первоначально приняла строковый префикс защитного кода `sb_secret_` за ключ; правило уточнено до токена с содержимым, отрицательный тест сохранен. После исправлений проверки прошли. Повторные браузерные прогоны вызваны новым prebuilt режимом, retry runner остается 0.

## До завершения публичной приемки

1. Получить решения о хостинге, Stadia и публичном email. Проверить конкретные Free-аккаунты/ресурсы и отсутствие дублей; при необходимости пользователь выполняет вход/CAPTCHA.
2. Окончательно проверить публичный состав/всю историю, сделать реальные осмысленные commits без выдуманной хронологии, создать repo/remote и push; прежний снимок сохранять локально при смене email.
3. Настроить конкретный deploy только после успешных тестов готового artifact, передавать только необходимые host credentials в deploy-job. Получить успешный реальный Actions run и связь commit/hash/deploy.
4. Разрешить точный HTTPS-origin Edge/Auth и домен Stadia. Сохранить loopback 8766 осознанно; JWT gateway/Auth/getUser/RLS оставить включенными. Примененную SQL 001 не переписывать.
5. На домене подтвердить A create/существующий участник/PNG/фото/reload, B не видит A и не читает файл, anon/private/public-file, delete cancel/confirm и полный baseline/unknown. Принять настоящие географические тайлы/атрибуцию, узкий экран/управление/ресурсы и отсутствие приватных файлов. До этих действий публичная версия не принята.
6. OS-picker остается ручной проверкой пользователя. Пароли проверяющим передать отдельно приватно, в README их нет. Форму сдачи/сообщения не отправлять. Peer review двух назначенных работ до **18 декабря 2026**.

Граница медиа остается: по одному прежнему cancelled_pending/in_flight у A/B, 15 728 640 байт каждому; неизвестные объекты/резервы не сбрасываются. Полная автоматическая уборка и строгая физическая квота не гарантированы.
