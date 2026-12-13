# Публичный выпуск и CI/CD, 13 декабря 2026

## HTTPS опубликован, приемка продолжается, 13 декабря

Первый deploy загрузил проверенный artifact на https://memory-map-jctspr.pages.dev/ (commit `9a2a94ed43f26f341f791a33911cfa5aa283d129`). [CI 49135796471](https://github.com/jctspr-tech/memory-map/actions/runs/49135796471) завершился failure только на HTTP-проверке: Pages штатно делает 308 /index.html → /. Manifest/JS/CSS/оба шрифта совпали. Проверка исправлена на канонический / с сохранением точного SHA-256 и запрета иных redirects; ее реальный повтор подтвердил все пять публичных файлов. Готовность CI с deploy еще не заявляется до нового success run.

Существующий Supabase обновлен только по CORS. Обе одноименные protocol.mjs в hosted пакете содержат тот же проверенный код; до изменения обе совпадали с прежним протоколом, кроме новой allowlist. Первое обновление затронуло не импортируемую копию, фактические пробы выявили 403 и это исправлено до live QA. Новый MMP_ALLOWED_ORIGINS содержит ровно http://127.0.0.1:8766 и https://memory-map-jctspr.pages.dev. Реальные OPTIONS: 204/точный ACAO для обоих, 403/без ACAO для foreign/lookalike/preview/null. POST с public anon JWT получает 401 при правильном ACAO: пользовательская Auth по-прежнему обязательна. SQL/RLS/JWT gateway не менялись; новой мутации дневника/unknown еще не было.

Stadia остается на login: реальная доменная авторизация/тайлы и публичный A/B-сценарий еще не приняты. Нельзя считать доступную страницу и совпавшие hashes полной публичной приемкой. Следующий CI должен завершить tests → release-artifact → deploy → проверку всех файлов, затем публичный A/B и карта.


## Cloudflare настроен, первый HTTPS deploy выполняется, 13 декабря

В текущем Cloudflare-аккаунте подтвержден план Free, до создания проектов не было. После временного unknown error создан ровно один Pages Direct Upload `memory-map-jctspr`, production branch main, source/Git connection отсутствует. Целевой URL https://memory-map-jctspr.pages.dev/ еще не принят как работающий сайт. Платежное средство/платный upgrade/домены не подключались.

С отдельным подтверждением пользователя создан токен только Cloudflare Pages: Edit для одного аккаунта, срок до 13 марта 2027. Проверены active и доступ к созданному проекту. Token/account ID сохранены только в GitHub Actions secrets; значение не печаталось и не сохранялось в локальный файл. Передача через одноразовую loopback-форму; первая попытка отвергнута Origin guard до внешних действий, после исправления Referrer-Policy same-origin прошла. Repo vars содержат только публичные config/имя проекта/URL. Временный приемник закрывается после передачи.

Deploy-job использует согласованный Wrangler 4.173.1 только в отдельном каталоге runner, без локальной установки и без dependencies приложения; получает тот же release artifact, сверяет manifest/config/hash и ничего не пересобирает. Последний успешный CI без deploy остается отдельным свидетельством; новый CI с deploy требуется дождаться. CORS код и точный публичный allowlist сейчас готовятся в существующем Supabase; JWT gateway/Auth/getUser/RLS сохраняются. Stadia все еще показывает login; регистрация/домен и реальные тайлы остаются непринятыми.


## Публичный Git и CI подтверждены, HTTPS ожидает входа, 13 декабря

Публичный [репозиторий](https://github.com/jctspr-tech/memory-map) содержит пять коммитов на `main`, текущий опубликованный SHA `c181510496860c6f70d045d04ce503c3af730804`. [GitHub Actions](https://github.com/jctspr-tech/memory-map/actions/runs/49133499378) фактически завершился success: test и release-artifact зеленые. Это CI/артефакт, еще не публикация сайта. Весь публикуемый main проверен перед push: 5 commits/125 unique blobs, известных credentials/личного email/путей пользователя не найдено; все author/committer email noreply. Отправлен только main, backup bundle и внутренние refs Codex остались локально.

Скачанный CI artifact проверен независимо: sourceDirty=false, пять файлов, commit/SHA-256 соответствуют manifest, artifactSha256 `e3525974c36128b29850aec614c403d439acc4815b5c10ffcbabc8a529e11a4a`. Точные исходные build-файлы не изменились относительно локальной проверки.

Wrangler отдельно согласован пользователем только в deploy-job, версия **4.173.1**, без локальной установки/изменения dependencies приложения. Локально добавлен deploy-job после release-artifact с download/hash gate, установкой CLI вне checkout до передачи credentials, отдельным шагом Pages upload без rebuild, защитой от устаревшего commit и HTTP-проверкой manifest/каждого файла. Эти новые изменения пока не закоммичены/не отправлены: имя Free Pages-проекта, URL и минимальные Cloudflare secrets еще не настроены. Deploy не запускался.

Cloudflare Dashboard и Stadia открыты на страницах входа. Сейчас нужен ручной вход/завершение Free-регистрации, CAPTCHA/email/terms при запросе сервиса. Общие решения Cloudflare Pages Free/GitHub Actions/Stadia Free/noreply/Wrangler уже подтверждены. После возврата управления: проверить реальные Free-аккаунты и отсутствие дублей, создать Pages Direct Upload без независимого Git-autodeploy, настроить точный домен/CORS/Stadia, финализировать CI deployment и публичную A/B-приемку. Публичный HTTPS URL/deployment пока отсутствуют. Backend/unknown/старый IndexedDB не менялись.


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
