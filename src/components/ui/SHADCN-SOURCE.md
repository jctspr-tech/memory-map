# Источники компонентов

Компоненты вручную перенесены 11 ноября 2026 года из официального реестра shadcn/ui, стиль new-york-v4:

`https://ui.shadcn.com/r/styles/new-york-v4/{name}.json`

Имена: button, input, textarea, label, native-select, card, alert, badge. Лицензия получена из https://raw.githubusercontent.com/shadcn-ui/ui/main/LICENSE.md и сохранена рядом.

Адаптация: TypeScript заменен на JSX; сохранены базовая структура, data-slot, cn, варианты через cva, Radix Slot и Label, нативные элементы и иконка Native Select. Размеры, переносы текста и стили фокуса подстроены под существующее демо. Native Select занимает всю ширину поля; Textarea сохраняет фиксированное число строк вместо автоматического роста. Неиспользуемые части API и демонстрационные примеры не переносились. CLI не запускался.

Цвета заданы переменными в src/ui.css по существующей палитре. Компоновка остается в src/styles.css. Глобальный Preflight не подключен, чтобы не сбрасывать имеющиеся стили и стили карты.
