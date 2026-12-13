# Реальные проверки Supabase, 12–13 декабря 2026

Дополнение 13 декабря: после описанного здесь backend-этапа приложение подключено отдельным разрешенным этапом. Текущий UI/Auth/лимиты/Moscow/pending и реальные браузерные результаты: [UI-приемка](ui-supabase-checks-2026-12-13.md). Формулировки ниже о неподключенном mock/UI являются состоянием до этого продолжения; backend-гарантии и граница unknown сохраняются. Рабочий локальный origin остался http://127.0.0.1:8766, SQL/Edge не изменялись.


Обновлено 13 декабря 2026 (результаты 12–13 декабря, timestamps свидетельств в UTC). Этап «ИДЗ2 · Тестовое подключение Supabase» разрешен пользователем. Проверен отдельный backend на искусственных данных; приложение остается mock/IndexedDB, не запускалось и к облаку не подключено. Исторический QA приложения не менялся. Этот отчет заменяет прежний план облачных проверок фактическими результатами.

## Что создано и применено

- Организация **memory-map-idz2-test**, `mfbfdpazvoqenhopjhsp`, Free. Один проект **memory-map-idz2-test**, ref `ggjumoklbfiqssvabewt`, Frankfurt/eu-central-1, Nano. [Dashboard](https://supabase.com/dashboard/project/ggjumoklbfiqssvabewt). API: `https://ggjumoklbfiqssvabewt.supabase.co`.
- Два подтвержденных синтетических email/password аккаунта: A `e1c1641c-a41e-48d9-86df-c5ce9a124214`, B `acd10fee-379c-40a1-b532-40475bb2f66a`. Ровно эти UUID в account_limits, квота каждому 300 000 000, timezone Europe/Moscow. Auth signup и anonymous sign-in выключены, email provider включен; другие провайдеры не включались. Участники посещений не являются Auth-аккаунтами.
- Два изначально пустых private бакета: `memory-photos`, 15 728 640 байт, JPEG/PNG/WebP; `memory-videos`, 50 000 000 байт, MP4/WebM. Privacy/cap/MIME сверены SQL и Storage admin API. Versioning/lifecycle/другие писатели не подключались. Чужих проектов/данных не было и они не использовались.
- PostgreSQL **17.12**, Auth **2.199.0**, PostgREST **17.1**. DB timezone UTC, collation en_US.UTF-8; события хранятся без зоны, проверка будущей минуты по Moscow. [001](../supabase/migrations/202612120001_memory_map.sql) и [002](../supabase/migrations/202612120002_finalize_alias.sql) выполнены транзакционно через SQL Editor. Это фактическое выполнение DDL, без CLI migration-history; первоначальная миграция не переписывалась после применения. SQL DML к Storage не выполнялся.
- `memory-media` развернута из [index.ts](../supabase/functions/memory-media/index.ts) и [protocol.mjs](../supabase/functions/memory-media/protocol.mjs), native Web APIs без SDK. JWT gateway **ON**, реальные пользовательские ES256 JWT приняты, затем проверены через Auth `/user`. Точный `MMP_ALLOWED_ORIGIN=http://127.0.0.1:8766`; origin будущего frontend еще не выбран. Service-role только в доверенном окружении функции/локального теста.
- Пароль БД вручную создал пользователь. Ключи/пароли/Auth-ответы не включены в этот отчет или Git. Приватные файлы в исключенном `work/supabase-live/`, каталог 0700, credential/state файлы 0600. Не печатать их содержимое. Никаких установок/платежного средства/платных планов/дополнений, remote/push/коммита/фронтенд-хостинга/CI/CD нет.

## Free-контекст до создания: пройдено

Перед созданием список организаций был пуст. После создания одной Free-организации Usage показывал **0 active projects**, Storage **0/1 GB**, egress **0/5 GB**, cached egress **0/5 GB**, Edge **0/500 000**, MAU **0/50 000**. Свободный слот и тариф проверены ДО создания проекта. Usage предупреждает о задержке до часа; эти числа относятся к preflight, а не текущему расходу. Две прикладные квоты не выделяют отдельную физическую емкость каждому аккаунту.

Первичные страницы прочитаны заново 12 декабря:

| Параметр | Опубликованное условие | Источник |
| --- | --- | --- |
| Free | $0, до двух активных Free-проектов суммарно по организациям Owner/Admin; paused не считаются | [Pricing](https://supabase.com/pricing), [Billing](https://supabase.com/docs/guides/platform/billing-on-supabase) |
| Объем/трафик | 1 GB Storage, 500 MB DB, 5 GB egress + 5 GB cached egress; возможна пауза после недели неактивности | [Pricing](https://supabase.com/pricing), [Storage usage](https://supabase.com/docs/guides/platform/manage-your-usage/storage-size) |
| Размер файла | Free global cap до 50 MB, bucket cap не выше global; в проекте фактически принят 50 000 000 | [File limits](https://supabase.com/docs/guides/storage/uploads/file-limits) |
| Edge Free | 256 MB памяти, worker wall clock 150 s, CPU 2 s, request idle 150 s; 500 000 вызовов | [Limits](https://supabase.com/docs/guides/functions/limits), [Invocations](https://supabase.com/docs/guides/platform/manage-your-usage/edge-function-invocations) |
| Standard upload | Выше 6 MB рекомендован resumable. Наш доверенный протокол использует один standard POST без retry | [Standard uploads](https://supabase.com/docs/guides/storage/uploads/standard-uploads) |

## Реальные A/B/anon и SQL: пройдено

[Сценарий native API](../supabase/tests/live-api.mjs), [SQL-каталог и ролевой probe](../supabase/tests/live-sql.sql). Реальные пароли/JWT хранятся приватно, в свидетельствах только статусы/коды/синтетические UUID/размеры/хеши. Два запуска сценариев одновременно запрещены lock-файлом: раннее параллельное локальное сохранение затерло пять результатов TUS/S3/CORS/JWT, они восстановлены из уже захваченного вывода инструмента и помечены evidence_source; облачные запросы не выдуманы и не повторены ради восстановления журнала.

| Проверка | Реальный результат |
| --- | --- |
| Вход A/B | 200, подтвержденный email; до allowlist оба получали MMP_ACCOUNT_NOT_ALLOWED |
| Anon: 7 клиентских RPC | 401 / 42501, нет доступа |
| Создать/прочитать/изменить/удалить посещение | Пройдено; id и createdAt сохранены, revision увеличивается; устаревшая revision отвергнута |
| Два посещения места | После первого delete место остается, после последнего удаляется; люди остаются |
| Повтор/идемпотентность | Повтор begin/finalize возвращает прежний результат; измененные параметры того же ID отвергнуты |
| Подмена owner/id/place/person/attachment | A/B не изменяют/не связывают чужое; неизвестный параметр RPC 404/PGRST202, лишнее поле payload 400/MMP_UNKNOWN_FIELD |
| B recover/cancel/edit/delete A | Чужая операция скрыта; MMP_OPERATION_NOT_FOUND/MMP_VISIT_NOT_FOUND; чужие связи отвергнуты |
| 5 service RPC от A/anon | 403/401, 42501; доступны только service_role |
| Прямой Data API к memory_map | 406/PGRST106: схема не exposed. Отдельно проверены DB grants/RLS, этот HTTP-ответ сам по себе их не доказывает |
| Каталог PostgreSQL | 7 таблиц RLS=true; у authenticated нет INSERT/UPDATE/DELETE, anon нет SELECT; SELECT только 5 предметных таблиц; account_limits/operations закрыты |
| Функции/grants | 12 public RPC: 7 authenticated, 5 service_role; 8 внутренних, anon/auth имеют только 2 read-helper; public RPC SECURITY DEFINER и search_path пустой |
| Ролевой DB probe | В транзакции A видит 1 visit/2 active files, B 0/0; новая функция той же migration-role недоступна anon/auth/service, rollback; CREATE public для authenticated=false |
| Moscow/даты | Событие возвращается 2026-12-10T12:30 без сдвига; future rejected при finalize; секунды/Z/24:00/невозможная дата/нулевой год отвергнуты |
| Люди | Повтор ID идемпотентен, измененный ID-параметр отклонен; Аня/аня конфликтуют внутри owner, одинаковое имя у B допустимо |
| Параллельные begin | [200,400], только одна uploading/sealed на владельца |

SET LOCAL role/request.jwt.claims проверяет именно PostgreSQL; подлинный JWT/Auth отдельно проверен HTTP-тестами. Каталог default privileges относится к роли postgres, не обещает закрытые defaults для любого будущего владельца DDL. Не подмешивалась широкая Storage policy ради теста; ее устойчивость проверена структурой restrictive policies, без runtime INSERT/DML в storage.objects.

## Реальный Storage и загрузки: пройдено

Малое фото PNG **68 байт**, WebM **660 байт** действительно загружены через hosted Edge. Синтетический WebM создан canvas/MediaRecorder VP8 без камеры/микрофона и декодирован Chrome до 320×180. Повтор upload вернул succeeded без второго claim; до finalize чтение staged запрещено, после finalize владелец скачал исходные байты с совпадающим SHA-256. Hosted Storage ответ Key/Id и SQL metadata size/MIME прошли проверки ack/verify/finalize.

| Прямой обход | Результат |
| --- | --- |
| Standard POST / upsert / signed upload | 400 AccessDenied/RLS, записи нет |
| TUS creation с телом | 403 с отказом RLS |
| S3 SigV4 session-token PUT | 403 AccessDenied, без создания новых S3 access keys |
| S3 GET своего active | 404 NoSuchKey, запрещенная операция; обычный JWT download при этом работает |
| B/anon download A, staged, public URL | 400 NoSuchKey/NoSuchBucket, байты не получены |
| Client list/delete | **200 []**, нет эффекта; исходный active файл повторно скачан с тем же SHA-256 |
| Signed download/copy/move | 400 NoSuchKey, исходный файл сохранен |
| Edge wrong Origin / invalid JWT / no JWT | 403 / 401 / 401; реальная проверка не отключалась |
| MIME/empty/owner+path override | 415 / 413 / 400 до claim |

TUS/S3 запросы построены по [Supabase resumable](https://supabase.com/docs/guides/storage/uploads/resumable-uploads), [S3 session-token auth](https://supabase.com/docs/guides/storage/s3/authentication) и [AWS SigV4](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_sigv-create-signed-request.html). Код тестов не использует SDK/новые зависимости. Ранее скачанные байты отозвать нельзя; мгновенный отзыв всех JWT после logout не проверялся и не обещается.

| Граница | Upload через hosted Edge | Проверка после upload |
| --- | --- | --- |
| Фото 15 728 640 | 200/succeeded, **9 111 ms**, request 01a26a39-3807-7ce9-90d4-911a606ca067 | Owner GET ровно cap, SHA-256 ebd71125ddbf22345179ce2effc559ef4ace63152418f9469f0bf9e7e4f27ad1; delete/cleanup, физический GET 400, charge 0 |
| Видео 50 000 000 | 200/succeeded, **68 768 ms**, request 01a26a3b-4a8a-7892-983b-77b97db1ac7d | Owner GET ровно cap, SHA-256 d765b5cf63a451acaa3fb89c941e99ca11e1ab9e841917a03c62eeb0564bb924; delete/cleanup, физический GET 400, charge 0 |
| Фото/video +1 | Первоначально TimeoutError/503/502; после bounded discard **413/MMP_FILE_BYTES** | Фото +1: 32 246 ms; видео +1: 106 957 ms. Ready/full reserve до отмены, штатная cleanup освободила только безопасные резервы |

Большие файлы содержат синтетическое PNG/EBML заполнение. Размер/передача/целостность подтверждены отдельно от кодека. 68,8 s — длительность клиентского запроса, не пик памяти/CPU worker. Стресс/медленная сеть/много worker не проверены, 50 MB нельзя объявлять надежными при любых условиях Free. Dashboard средняя память не заменяет измерения пика этого запроса.

## Квота, гонки, recover и очистка

- Реальные ограничения 11 фото/3 видео/запрещенный MIME/заявленный клиентом size отвергнуты. 10 фото+2 видео резервируют **257 286 400**, после cancel ready cleanup возвращает 0.
- Три отмененных набора по 100 000 000 дают **300 000 000** pending charge; следующее фото MMP_QUOTA. Create/delete без новых медиа работают при полном резерве. Штатная ready cleanup освобождает все безопасные резервы; физически тариф не заполнялся.
- Два локальных native обработчика синхронизированы после настоящих manifest-read: реальная БД выдала ровно один claim, статусы 202/200, **один исходящий Storage POST**. Это управляемый конкурентный тест реального backend, не гонка двух hosted workers и не mock БД.
- Cancel после claim при искусственно задержанном настоящем POST: cleanup 202/full reserve; поздний реальный success+ack не активирует файл, следующая hosted cleanup 200 очищает.
- Cancel/seal до claim закрывают upload (409/MMP_UPLOAD_CLOSED). Verify неполного набора возвращает MMP_UPLOAD_UNSETTLED и транзакционно сохраняет полные резервы; смешанные ready/succeeded очищаются.
- Искусственно потерянный ответ committed ack: handler 202, recover показывает durable succeeded, cancel/cleanup успешны. Искусственно потерянный ответ remove: 503/full reserve до безопасного idempotent retry и SQL-проверки отсутствия.
- Искусственно потерянный finalize-ответ после реального commit: recover(id), прежний результат/файлы сохранны; cancel committed не удаляет их. Это моделирование потери ответа, не падение провайдера.
- Заключительная edit cleanup удалила только исключенное PNG; оставленное WebM повторно скачано с прежним SHA-256. Последующий явный delete удалил WebM физически, пустое место исчезло, человек сохранился. B Edge-upload по A manifest получил 409, B upsert A active — 400/RLS, B delete — 200 [] без эффекта с неизменным owner SHA-256. Final recover A/B вернул 202 только для намеренных unknown.

## Явная незакрытая граница unknown

Сбои введены тестом в локальный native handler с **настоящими** Auth/PostgreSQL/Storage; это не наблюдение реальной аварии провайдера.

| Аккаунт | Искусственный сбой | Результат |
| --- | --- | --- |
| B | Claim в БД commit, ответ потерян до dispatch | 0 исходящих POST, in_flight, сейчас объекта не видно, cleanup **202**, резерв **15 728 640** |
| A | Реальный Storage POST завершен, квитанция потеряна до ack | 1 POST, объект **68 байт** видим администратору, in_flight, cleanup **202**, резерв **15 728 640** |

Повтор того же claim не выдает разрешение вновь. Ни видимость, ни отсутствие metadata не снимают charge. Эти два файла/резерва намеренно оставлены; неизвестный объект не удалялся, счетчики не обнулялись. После cancel новые мутации без медиа проходят, прежний active A-файл сохранил SHA-256. До заключительного edit/delete charge A=15 729 368 (728 active + полный unknown), B=15 728 640. После edit/delete и API/SQL сверки: **A=B=15 728 640**, visits=0, places=0, people=2, active_files=0, unknown_files=2; в Storage metadata ровно **1 объект 68 байт** в memory-photos, в memory-videos 0. Оба владельца не читают cleanup-объекты; A unknown виден только администратору. SQL сумма charged_bytes совпала с recover; временная default_probe отсутствует, alias 002 присутствует. Бессрочный резерв, исчерпание доступности медиа при заполнении unknown, отсутствие строгой физической квоты и полной автоматической уборки остаются ограничениями.

## Исправления по реальным ошибкам

1. Hosted Edge передает пустой POST как ненулевой ReadableStream. Проверка request.body!==null ошибочно давала 400 для recover/verify/cleanup. Теперь проверяются фактические нулевые байты; непустое тело по-прежнему запрещено. Функция обновлена, реальные контрольные POST прошли; добавлен Node regression.
2. Первый реальный finalize вернул PostgreSQL **42702**, `a.owner_id ambiguous`: переменная record a конфликтовала с UPDATE alias a. [002](../supabase/migrations/202612120002_finalize_alias.sql) заменяет только alias на kept_file, сохраняет grants/search_path/данные/состояния. Неуспешная транзакция откатилась; тот же sealed operation восстановлен и finalized после upgrade. Примененная 001 сохранена побайтово (SHA-256 5abc2fec6ddbbec3a0dd4d7fe05b9ef188f1ea166b6600eae60f1290a2725837).
3. Ранний отказ от большого входного тела не дал стабильного 413. Первая попытка explicit cancel не помогла (503); несколько запросов оборвались транспортной ошибкой до claim. Незавершенные ready операции явно восстановлены и очищены через API, без сброса неизвестных резервов. В [issue Supabase #39287](https://github.com/supabase/supabase/issues/39287) описан похожий unread-body симптом; связь с нашим случаем — предположение. Реализован bounded discard без накопления и без claim, с чтением EOF для cap+1. Budget cap+1 ограничивает цикл, последний транспортный chunk может пересечь budget; после этого поток отменяется. Размер собственного буфера не растет; произвольно большие/медленные тела могут завершаться транспортной ошибкой вместо 413. Реальный повтор дал 413 для 15 728 641 и 50 000 001. Request IDs: 01a26c69-0420-7456-a1ec-cc5aab70ea4a, 01a26c9d-386e-7e8e-9570-97724440895b. Обычный valid-file путь не менялся; один worker по-прежнему буферизует один upload.

## Локальные проверки и границы результата

`node --test supabase/tests/media-protocol.test.mjs`: **22/22**, без skipped/fail. Проверки используют подмененные API; в дополнение к прежним 20 добавлены hosted-empty-POST и bounded rejected-ingress regression. `python3 supabase/tests/sql-static.py`: PASS 20 функций/7 RLS-таблиц/5 service RPC, структурный текстовый контроль первой миграции. Синтаксис Node не является Deno typecheck, CLI/Deno/psql/Docker не устанавливались. Реальная компиляция/исполнение SQL подтверждены отдельно hosted PostgreSQL.

Не выполнены: UI-адаптер/подключение приложения, UI/лимиты/Moscow/pending-ошибки, тесты приложения/CI/CD/публичный домен/публичная приемка; широкая permissive-policy runtime-подстановка; точный пик памяти 50 MB; воспроизведение большого padded видео; исчерпывающие реальные аварии/медленные сети/гонки hosted workers. Не решена полная автоматическая ликвидация unknown. Приложение и публичная версия готовыми не объявляются.


## Свидетельства и сохранность

[Санитизированный журнал](supabase-live-results-2026-12-12.json) содержит реальные HTTP-статусы/коды, размеры/хеши/request IDs и явно помеченные искусственные сбои; исходные неудачные +1 сохранены рядом с успешными повторами. Полный код сценариев в supabase/tests/, приватное окружение в исключенном work/. Часть проверок выполнена через UI SQL Editor и помечена отдельно от API-журнала. Журнал не содержит паролей/ключей/JWT/email. Он не включает сырые Auth-ответы или provider request headers.

Сверены 37 защищенных tracked-файлов src/package*/DESIGN/исторических материалов с HEAD: различий нет. SQL 001 сохраняет исходный SHA-256. Новый ограниченный поиск credential-шаблонов по серверным файлам/документам/журналу совпадений не нашел; это не полный аудит безопасности. git diff --check и синтаксические проверки прошли. Нового коммита/remote нет. Старые медиа и хранилища приложения не открывались, сборка/приложение не запускались. Временный loopback admin bridge после завершения остановлен; постоянного локального фонового сервиса нет.

Следующий отдельный этап — подключение приложения с сохранением функций/данных/дизайна и честным UI для 202/unknown/quota, затем согласованные тесты приложения/CI/CD/HTTPS/публичная приемка. Полную автоматическую уборку неизвестных загрузок считать незакрытой. Дата сдачи не заменяет эти оставшиеся работы.
