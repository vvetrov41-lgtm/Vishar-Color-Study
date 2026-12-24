// Texts of the Print section (B11). Russian defines the keys; the others must have them all.
const ru = {
  title: 'Печать A4 1:1', width: 'Ширина рисунка, см', size: '{w} × {h} см · листов A4: {n}',
  layout: 'Раскладка', one: 'Один лист', all: 'На все листы', reset: 'Вернуть авто-раскладку',
  orient: 'Ориентация', auto: 'Авто', portrait: 'Портрет', landscape: 'Альбом',
  overlap: 'Перекрытие, мм', margin: 'Поля принтера, мм', more: 'Дополнительно', mirror: 'Зеркально',
  ruler: 'Поправка принтера: сколько мм получилось на линейке 100 мм', rulerNote: 'Напечатай PDF, измерь линейку и впиши длину. Хранится только на этом устройстве.',
  sheets: 'Листы', sheet: 'Лист {id}', nudge: 'Сдвиг листа {id} на 1 мм (Shift: 10 мм)', left: 'влево', right: 'вправо', up: 'вверх', down: 'вниз',
  ppi: 'Разрешение на бумаге: {n} ppi', low: 'Меньше 150 ppi: печать будет заметно мягкой.',
  pdf: 'Сохранить PDF 1:1', pngOne: 'PNG листа {id}', pngAll: 'PNG всех листов', cancel: 'Отмена', again: 'Сохранить ещё раз',
  preparing: 'Готовим изображение в полном размере…', progress: 'Лист {i} из {n}', done: 'Готово. Фактически {ppi} ppi.', cancelled: 'Отменено.',
  failed: 'Не получилось: {e}', tooMany: 'Слишком много листов. Уменьши ширину.',
  note: 'Лист двигается, рисунок остаётся целым. Печатай в масштабе 100 % и проверь линейку на первой странице.',
  pngNote: 'PNG: 300 dpi. Если программа печати игнорирует это, выбери размер 100 % вручную.',
  stage: 'Листы поверх рисунка', fit: 'Вписать', loading: 'Загружаем рисунок…',
};
export type PrintKey = keyof typeof ru;
const en: Record<PrintKey, string> = {
  title: 'Print A4 1:1', width: 'Artwork width, cm', size: '{w} × {h} cm · A4 sheets: {n}',
  layout: 'Layout', one: 'One sheet', all: 'All sheets', reset: 'Back to automatic layout',
  orient: 'Orientation', auto: 'Auto', portrait: 'Portrait', landscape: 'Landscape',
  overlap: 'Overlap, mm', margin: 'Printer margin, mm', more: 'More', mirror: 'Mirror',
  ruler: 'Printer correction: measured length of the 100 mm ruler, mm', rulerNote: 'Print the PDF, measure the ruler and enter the length. Stored on this device only.',
  sheets: 'Sheets', sheet: 'Sheet {id}', nudge: 'Move sheet {id} by 1 mm (Shift: 10 mm)', left: 'left', right: 'right', up: 'up', down: 'down',
  ppi: 'Resolution on paper: {n} ppi', low: 'Below 150 ppi: the print will look noticeably soft.',
  pdf: 'Save PDF 1:1', pngOne: 'PNG of sheet {id}', pngAll: 'PNG of all sheets', cancel: 'Cancel', again: 'Save again',
  preparing: 'Preparing the full-size image…', progress: 'Sheet {i} of {n}', done: 'Done. Actual resolution {ppi} ppi.', cancelled: 'Cancelled.',
  failed: 'Failed: {e}', tooMany: 'Too many sheets. Reduce the width.',
  note: 'The sheet moves; the artwork stays whole. Print at 100% and check the ruler on the first page.',
  pngNote: 'PNG: 300 dpi. If your print app ignores that, set the size to 100% by hand.',
  stage: 'Sheets over the artwork', fit: 'Fit', loading: 'Loading the artwork…',
};
const es: Record<PrintKey, string> = {
  title: 'Imprimir A4 1:1', width: 'Ancho del dibujo, cm', size: '{w} × {h} cm · hojas A4: {n}',
  layout: 'Distribución', one: 'Una hoja', all: 'Todas las hojas', reset: 'Volver a automático',
  orient: 'Orientación', auto: 'Auto', portrait: 'Vertical', landscape: 'Horizontal',
  overlap: 'Solape, mm', margin: 'Margen de impresora, mm', more: 'Más', mirror: 'Espejo',
  ruler: 'Corrección de impresora: medida de la regla de 100 mm, mm', rulerNote: 'Imprime el PDF, mide la regla y escribe la longitud. Se guarda solo en este dispositivo.',
  sheets: 'Hojas', sheet: 'Hoja {id}', nudge: 'Mover la hoja {id} 1 mm (Shift: 10 mm)', left: 'izquierda', right: 'derecha', up: 'arriba', down: 'abajo',
  ppi: 'Resolución en papel: {n} ppi', low: 'Menos de 150 ppi: la impresión se verá poco nítida.',
  pdf: 'Guardar PDF 1:1', pngOne: 'PNG de la hoja {id}', pngAll: 'PNG de todas las hojas', cancel: 'Cancelar', again: 'Guardar otra vez',
  preparing: 'Preparando la imagen a tamaño completo…', progress: 'Hoja {i} de {n}', done: 'Listo. Resolución real {ppi} ppi.', cancelled: 'Cancelado.',
  failed: 'No se pudo: {e}', tooMany: 'Demasiadas hojas. Reduce el ancho.',
  note: 'La hoja se mueve; el dibujo queda intacto. Imprime al 100 % y comprueba la regla de la primera página.',
  pngNote: 'PNG: 300 ppp. Si la app de impresión lo ignora, elige tamaño 100 % a mano.',
  stage: 'Hojas sobre el dibujo', fit: 'Ajustar', loading: 'Cargando el dibujo…',
};
export const PRINT_STRINGS = { ru, en, es };
