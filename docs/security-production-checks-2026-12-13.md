# Безопасность зависимостей и production-проверки, 13 декабря 2026

Этап завершен локально: **полный npm audit 0, runtime audit 0; 42/42 Node, SQL-static, 6/6 mocked production-browser, 2/2 smoke, 1/1 live production-browser A/B, build и diff-check**. [Санитизированные результаты](security-production-results-2026-12-13.json). Публикация/remote/CI/CD/коммит не выполнялись.

## Обновления и обоснование

До изменений полный audit сообщал 5 затронутых пакетов: 4 moderate + 1 critical, все в dev-цепочках shadcn. Это количество пакетов с advisories и их зависимых родителей, не пять независимых уязвимостей продукта. Runtime audit ранее уже был 0; это не устраняло замечания dev.

| Пакет | До | После | Причина |
| --- | --- | --- | --- |
| shadcn, единственная измененная прямая devDependency | 4.23.0 | 4.24.1 | Версия, предлагаемая audit; штатно требует исправленную цепочку ts-morph |
| @shadcn/registry | 0.2.1 | 0.3.1 | Точная зависимость новой shadcn |
| ts-morph | 26.0.0 | 28.0.0 | Новая поддерживаемая цепочка @ts-morph/common/minimatch |
| @ts-morph/common | 0.27.0 | 0.29.1 | Диапазон ~0.29.0 от ts-morph, minimatch ^11.0.1 |
| minimatch | 10.2.6 | 11.0.13 | Исправления globparts amplification и escape matching |
| cross-spawn | 7.0.6 | 7.1.2 | Совместимый с execa/@dotenvx диапазон 7.x, закрывает три Windows advisories |
| @isaacs/nonrecursive-glob-match | отсутствовал | 1.1.0 | Новая обязательная transitive-зависимость minimatch |

Прямой shadcn сохранен, вручную перенесенные UI-компоненты не менялись. CLI/init/create/codegen не запускались. Необходимые major-переходы вложенных ts-morph/minimatch приходят через штатный shadcn minor; принудительных overrides нет. React 19.3.1, Vite 8.3.7, Playwright 1.66.0 и все остальные прежние версии сохранены. Других прямых зависимостей не добавляли и не удаляли.

Критичный [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) относится к Windows cmd.exe и недоверенным аргументам batch-команд. Дополнительные [GHSA-m6qr-m48x-3xhh](https://github.com/advisories/GHSA-m6qr-m48x-3xhh) и [GHSA-w3gc-668g-rf8f](https://github.com/advisories/GHSA-w3gc-668g-rf8f) также учтены. Это не свидетельство удаленного взлома браузерного дневника; Windows exploit на macOS не воспроизводился. Для minimatch учтены [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) и [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4). Версии/диапазоны перепроверены через npm registry и официальные источники: [shadcn 4.24.1](https://github.com/shadcn-ui/ui/releases/tag/shadcn%404.24.1), [ts-morph 28](https://github.com/dsherret/ts-morph/releases/tag/28.0.0).

Выполнены `npm install --save-dev --save-exact shadcn@4.24.1 --ignore-scripts`, целевой `npm update cross-spawn --ignore-scripts`. npm первоначально освежил 45 пакетов, включая не требовавшие обновления Babel и другие transitive. В lock возвращены исходные registry/resolved/integrity-записи всех пакетов вне необходимой цепочки; затем `npm install --package-lock-only --ignore-scripts` подтвердил согласованность. Окончательный diff меняет ровно 6 существующих пакетов и добавляет 1 transitive. `npm ci --ignore-scripts` успешно установил этот lock, audit остался 0. `npm audit fix --force`, исключений advisory и обхода отчета devDependencies не было.

## Полный audit и runtime audit

| Команда | Результат |
| --- | --- |
| `npm audit --json` до изменений | 4 moderate + 1 critical |
| `npm audit --json` после изменений | 0 info/low/moderate/high/critical |
| `npm audit --omit=dev --json` после изменений | 0 info/low/moderate/high/critical |
| `npm ci --ignore-scripts` | Успех, 0 vulnerabilities |

Node.js 24.21.0, npm 11.19.0, macOS ARM64. Это результат npm advisory database на момент проверки, не полный аудит продукта/сервисов.

## Node и SQL

`npm test`: **42/42** (20 клиентских + 22 серверных), 0 fail/skipped. Это моки API. `npm run test:sql`: **PASS, 20 functions/7 RLS tables/5 service RPC**, только текстовая структура SQL. Нового применения миграций/облачной компиляции не было.

## Production mocked и smoke

Сначала проверены command и cwd процесса, занимавшего 8766: это Vite данного проекта. Остановлен только этот процесс. После освобождения порта выполнены команды без E2E_REUSE_SERVER; `e2e/serve.mjs` каждый раз сделал build, затем preview. Playwright завершал только свои preview-процессы.

| Команда | Результат | Конфигурация |
| --- | --- | --- |
| `npm run test:e2e` | **6/6**, 7.6 s | Production build+preview 127.0.0.1:8766, fake public URL/key |
| `npm run test:e2e:smoke` | **2/2**, 3.1 s | Такой же production build+preview; подмножество шести |

Настоящий Chromium Headless Shell 160.0.8195.19 / r1259, Playwright 1.66.0. Auth/RPC/Edge/Storage/тайлы подменены существующими ручными моками. Покрытие прежнее: вход на широком/узком, ошибка пароля, mobile map/form, create/фото/reload/edit-cancel/save/delete-cancel/confirm, обязательная/будущая дата, network failure/lost finalize/recover. Mocked-набор не доказывает облачную безопасность.

## Production live A/B

В доверенном локальном launcher учетные данные существующих A/B прочитаны из исключенного work/supabase-live и переданы в память дочернего npm как E2E_*; public URL/key явно переданы как VITE_*. Reuse/debug переменные сняты, `.env.e2e.local` не создавался. Команда **`npm run test:e2e:live`** запустила собственный build+preview на 8766 с настоящей публичной конфигурацией прежнего Free backend, **1/1 PASS, B включен**. Подмены backend/тайлов в live нет. Trace/video/screenshots/storageState/error-context и сырой вывод ошибок по-прежнему отключены.

Создана только собственная уникально помеченная E2E-запись с существующим участником и PNG 68 байт. Пройдены будущая дата без мутации/потери черновика, create, просмотр фото/Escape/возврат фокуса, authenticated download SHA-256, reload с прежними данными, B без записи A и с неизменным baseline, повторный вход A, delete-cancel/confirm. Фото SHA-256: `5e3d382db4dd83d59aa5742793ad6b7903409e865c83bcbc54835049f043bc15`.

Независимые read-only owner RPC до и после live сравнили весь diary/recovery в памяти и исходные unknown hashes предыдущего e2e-отчета. После штатного удаления **A/B visits=places=0, people=2/1, charged=15 728 640 каждому, pending=1 каждому**. ID/состояния/файлы/резервы прежних unknown не изменились. Новых людей/аккаунтов нет. Административный обход физического Storage не выполнялся. Cleanup касается только известных ID своего запуска, не массового sweep. Бессрочные unknown и отсутствие строгой физической квоты остаются.

## Отдельная сборка

`npm run build`: **PASS**, Vite 8.3.7, 2203 модуля, 570 ms. Финальный dist проверен на настоящий public URL/key существующего проекта и отсутствие fake mocked config; `.env.local` содержит только две публичные переменные. Bundle/asset hashes сохранены в результатах. Это отдельное свидетельство сборки, пользовательский сценарий подтвержден live-прогоном выше. Затем **dev восстановлен на 127.0.0.1:8766** с прежней командой.

## Сохранность и проверка секретов

До работ записаны SHA-256 155 значимых файлов. По итогам среди прежних файлов изменены только package.json/package-lock.json и четыре разрешенных документа AGENTS/PRD/STATUS/README. Src, CSS, компоненты, локальный Manrope, карта, DESIGN, backend/SQL, конфигурация Vite/Playwright, тесты, старые отчеты и локальные медиа побайтово сохранены. Старый IndexedDB/mock-profile не открывался/не переносился, браузерные contexts изолированы.

Поиск точных известных тестовых паролей/email и privileged credentials из доверенных локальных config/state: **0 совпадений** в Git-кандидатах, финальном dist, локальных результатах этапа и единственном Git-коммите (58 файлов). Credentials не печатались. Work/outputs/env/dist/браузерные артефакты исключены Git; .gitignore менять не потребовалось. Это ограниченный поиск известных значений, не полный анализ личных данных/всех секретов/зависимостей. Исторические отчеты с прежним audit не переписаны.

Retry=0; все тесты прошли с первого запуска, исправлений кода продукта/тестов для совместимости не понадобилось. Единственные наблюдавшиеся предупреждения mocked-run: конфликт NO_COLOR/FORCE_COLOR у Node/Playwright, без влияния на сценарии. Новых npm security/engine/deprecation предупреждений после обновлений не было. `git diff --check` прошел.

## Что осталось для публичного выпуска

Отдельно согласовать бесплатные CI/HTTPS-хостинг и публикацию, проверить окончательный состав/всю историю Git и исключенные ссылки, сделать осмысленные коммиты. Подтвердить связь commit/успешный CI/deploy и провести публичную приемку в приватном окне: основной сценарий/reload, A/B и прямые записи/файлы, реальные тайлы/атрибуцию и условия Stadia на публичном домене. Подготовить ссылки сдачи; peer review двух работ до 18 декабря. OS-picker остается ручной проверкой. Полный скринридер/все визуальные состояния/50 MB stress и прямые RLS/Storage-атаки заново не проверялись. Audit 0 и локальная production-приемка не означают готовую публичную сдачу.
