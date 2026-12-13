# Публичный выпуск и приемка, 13 декабря 2026

[Приложение](https://memory-map-jctspr.pages.dev/) · [репозиторий](https://github.com/jctspr-tech/memory-map) · [принятый CI с deploy](https://github.com/jctspr-tech/memory-map/actions/runs/49136368789) · [текущая версия и hashes](https://memory-map-jctspr.pages.dev/release.json) · [workflow](https://github.com/jctspr-tech/memory-map/actions/workflows/ci.yml)

Публичный выпуск выполнен и принят в описанных ниже границах. Контрольная версия приемки `6e83bee9ac4888c876178f61781896f7cb12b72c`: jobs test/release-artifact/deploy — success. Последующие документационные commits проходят тот же pipeline; текущую версию определяет публичный manifest, а не сохраненная в этом отчете историческая строка. Обновление документации не является новой продуктовой функцией.

## Площадки и условия

| Сервис | Фактическое состояние |
| --- | --- |
| GitHub | Публичный jctspr-tech/memory-map; стандартный ubuntu-24.04 runner, Node 24.21.0; artifact retention 1 день, кеш не включен |
| Cloudflare | Подтвержден Current plan Free; один Pages Direct Upload memory-map-jctspr, main, без Git connection; платежные данные/upgrade не добавлялись |
| Stadia | Существующая Default Property; точный memory-map-jctspr.pages.dev, wildcard=false, API keys=0; trial до 27 декабря и $0 invoice, платное продление не включалось |
| Supabase | Прежний выделенный Free backend ggjumoklbfiqssvabewt; новых проектов/аккаунтов/бакетов нет |

[Cloudflare limits](https://developers.cloudflare.com/pages/platform/limits/): Free допускает 20 000 файлов, 25 MiB на файл; release содержит пять файлов плюс manifest. [GitHub billing](https://docs.github.com/en/actions/concepts/billing-and-usage): стандартные runner публичного repo бесплатны. По [Stadia pricing](https://stadiamaps.com/pricing/) после бесплатного trial остается Free без upgrade: некоммерческое использование, 200 000 credits/месяц, дополнительный расход не подключен. Произвольный внешний outage/блокировка провайдера не исключены; сайт реально открывался из сети пользователя и из GitHub runner.

## Связь Git, CI и артефакта

Контрольный GitHub production deployment 8515918203 — success, URL основного сайта. Cloudflare version URL https://89acd7de.memory-map-jctspr.pages.dev соответствует проверенному artifact, но для сценариев используется только основной origin: preview-origin не разрешен в Edge.

Artifact ID 16685786078, name release-dist-6e83bee9ac4888c876178f61781896f7cb12b72c; archive digest `cf362e9cf5efb6a9cb0cc0d33cc2efbfa950567c2402c35eaff15e8b4d81fa96`, file-manifest hash `75a1fa33880d740db7bdca80190aea6fb4dfdc3763ac34f17e57c72c4f016506`. Build/check/prebuilt-browser/download/deploy/HTTP-check используют один artifact. sourceDirty=false, backend/config проверены, fake bundle не допускается.

Wrangler 4.173.1 установлен только в отдельном временном каталоге runner, без локальной установки и dependencies приложения. Cloudflare token только Pages: Edit в одном аккаунте, до 13 марта 2027, сохранен в GitHub Actions secrets. Credentials передаются только upload-step после установки CLI. Test passwords/privileged Supabase keys в CI не передавались. PR, включая forks, не входит в release/deploy path. Публикация старого commit после нового main отклоняется.

## Что реально прошло

| Проверка | Результат и граница |
| --- | --- |
| Воспроизводимая установка | npm ci --ignore-scripts; lock воспроизведен без изменения версий |
| Полный/runtime audit | 0/0 в реальном CI; не полный аудит приложения |
| Node | 45/45, включая 42 прежних, два CORS и один release gate; API подменены |
| SQL-static | 20 functions, 7 RLS tables, 5 service RPC; только структура |
| Production mocked browser | 6/6, два smoke включены; отдельный .e2e-dist |
| Настоящий release bundle | Одна сборка, 6/6 prebuilt mocked browser; hashes не менялись |
| Публичные файлы | Все пять файлов совпали с manifest; настоящий config, sourceDirty=false |
| HTTPS A/B live | 1/1, retry 0, genuine Auth/RPC/Edge/Storage, отдельный чистый context |
| Прямой доступ к A-фото | B/anon/public-file: 400/400/400; owner bytes/SHA-256 совпали |
| CORS | local/public exact: 204/ACAO, foreign/lookalike/preview/null: 403 без ACAO; отдельные POST с настоящим A JWT от foreign/lookalike/preview также получили 403/MMP_ORIGIN |
| JWT gateway | Settings ON, Save changes disabled; invalid JWT: 401/UNAUTHORIZED_INVALID_JWT_FORMAT |
| Карта после Stadia domain setup | 16 настоящих browser tiles 200/decoded; один tile просмотрен как география Москвы; без mock |
| UI/resources | 1280×800 и 390×844, scrollWidth=clientWidth; Manrope; поля/действия формы, cancel/logout; четыре JS/CSS/font ресурса 200 |
| Атрибуция | Видима, со ссылками Leaflet/Stadia Maps/OpenMapTiles/OpenStreetMap |
| Приватные HTTP paths | .env/.git/work/outputs/src/server-source вернули обычный SPA HTML; известных приватных значений нет |

Live выполнил вход A, выбор существующего участника, создание одной маркированной записи с PNG 68 байт, будущую дату без мутации/потери черновика, фото/Escape/focus, download hash, reload, B без записи A, повторный вход A, delete-cancel/confirm. Trace/video/screenshots/storageState/error-context отключены. OS-picker не проверяется setInputFiles.

A/B вернулись к полному diary/recovery baseline: visits=places=0, people=2/1, charged=15 728 640 каждому, pending=1 каждому. Прежние unknown IDs/состояния/файлы/резервы не изменились. Cleanup только собственных известных IDs; потерянный finalize сначала recover, committed не cancel. Новых людей/аккаунтов не создавали, 50 MB stress не повторяли. Read-only карта/форма не сохраняла новые записи.

## Git, секреты и сохранность

Исходный снимок 688f9a2 сохранен в исключенном локальном bundle, вне публикуемых refs. Публичный корень b438fc7ce93b4a2bbec663525884d93d3802ba64 имеет то же дерево/времена с noreply из подтвержденных GitHub ID/login. Глобальные настройки Git не менялись. Новые commits группируют реальный backend/UI/tests/docs; выдуманной прошлой хронологии и утверждений о проверке промежуточных commits нет. Push — только явный main, без backup refs/tags/Codex refs.

Перед первым push проверены 5 commits/125 unique blobs и известные credentials/email/пользовательские пути; совпадений нет. Следующие commits проверялись отдельно. Финальный pre-commit scan: 101 кандидатов и 7 существующих commits/140 уникальных blobs, 0 known/private-pattern/JWT/path совпадений, 0 отсутствующих Markdown paths; metadata author/committer noreply. После создания итогового commit вся публикуемая история повторно проверяется до push. Это ограниченный known-value/path scan, не доказательство отсутствия всех возможных секретов. Work/outputs/env/dist/auth state/медиа исключены; имена/пароли A/B не опубликованы. Cloudflare token не печатался/не сохранялся в локальный файл; одноразовый loopback receiver завершен.

87 ссылок на исключенные изображения/локальные архивы помечены «локальный архив, не публикуется», сами материалы сохранены на диске. Публичные Markdown-ссылки проверяются по Git-составу. История QA не переименована в новую приемку. Src/UI/CSS/Manrope/карта и старый storage.js сохранены; небольшой diff generated CSS между документационными builds объяснен неиспользуемым utility .fixed из сканирования документации Tailwind. Каждый текущий artifact принимается самостоятельно.

## Исправленные проблемы этапа

Первый Pages create вернул transient unknown error; перед повтором подтвержден пустой список, затем создан ровно один проект. Первый deploy CI 49135796471 прошел upload, но post-deploy check отклонил штатный 308 /index.html → /. Проверка переведена на канонический / с точным hash и запретом других redirects; CI 49136368789 полностью success.

Hosted пакет Supabase содержал две одноименные protocol.mjs. После обновления первой реальный CORS probe выявил 403; вторая импортируемая копия оказалась побайтово прежним протоколом. Обе получили только проверенный CORS diff, после чего реальные probes прошли. SQL/Auth/getUser/RLS не менялись. Временное переключение несохраненной Settings-формы после чтения еще загружавшегося UI отменено без Save; сохраненный JWT gateway ON подтвержден отдельно. Временный read-only surface probe исправил собственные шаги выбора точки/имя cancel; приложение для прохождения не менялось.

## Материалы и оставшееся

[Материалы сдачи](submission-idz2-2026-12-13.md), [команды запуска/тестов](../README.md), [санитизированные результаты](public-release-results-2026-12-13.json), [медиа-контракт](supabase-contract-2026-12-12.md).

Обычный OS file picker требует ручной проверки пользователя. Две peer review до 18 декабря 2026 и отправка формы остаются за пользователем. Проверяющим войти в выданные A/B аккаунты, полученные отдельно приватно. Не обещаются оценка, полная автоматическая очистка и строгая физическая квота. Не выполнялись полный скринридер-аудит/все кодеки/повторный 50 MB stress. Платные услуги/домен/overage не подключались. Сообщения преподавателю и форма сдачи не отправлялись.
