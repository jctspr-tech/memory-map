# ИДЗ2: ссылки и проверка, 13 декабря 2026

- Приложение: [https://memory-map-jctspr.pages.dev/](https://memory-map-jctspr.pages.dev/)
- Публичный Git: [jctspr-tech/memory-map](https://github.com/jctspr-tech/memory-map)
- CI/CD: [workflow](https://github.com/jctspr-tech/memory-map/actions/workflows/ci.yml), [принятый запуск с deploy](https://github.com/jctspr-tech/memory-map/actions/runs/49136368789)
- Текущий опубликованный commit и SHA-256: [release.json](https://memory-map-jctspr.pages.dev/release.json)
- Проверенные результаты и ограничения: [отчет](public-release-checks-2026-12-13.md), [JSON](public-release-results-2026-12-13.json)

Проверяющему получить тестовый email/пароль A или B отдельно от автора приватным способом. Не использовать личные воспоминания/медиа. Самостоятельной регистрации нет. Вход → «Добавить воспоминание» → точка карты → существующий участник → прошлые дата/время → маленькое PNG → сохранить → фото → reload. Другой аккаунт не должен видеть запись/читать файл. Удаление сначала можно отменить, затем подтвердить; удалять только свою тестовую запись.

На HTTPS реально прошли A/B/фото/reload/изоляция/прямые file checks/delete/cleanup. Картографические тайлы и видимая атрибуция проверены после точной Stadia domain authentication. CI выполняет audit/unit/SQL-static/mocked browser/build/hash gates и публикует тот же artifact без rebuild; mocked CI не объявляется живым RLS.

Локальный запуск и команды тестов: [README](../README.md). Пароли, service-role, work/env/browser state/личные медиа в Git и bundle не входят. Два прежних unknown резерва сохраняются, полной автоматической физической cleanup нет. OS file picker остается ручным. Площадки бесплатные в указанных лимитах; нет платного upgrade, платежного средства, auto-overage или покупки домена.

Сдача **13 декабря**, peer review **двух назначенных работ до 18 декабря 2026**. Форму и сообщения отправляет пользователь; этот проект не отправлял их автоматически. Оценка не обещается.
