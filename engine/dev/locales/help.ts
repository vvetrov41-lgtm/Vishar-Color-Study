// Help sheet texts (RU / EN / ES) from the redesign source help.js.
// Texts are copied as they are. Placeholders like {open} are resolved at render time by
// fillPlaceholders(): keys that exist in locales/ru.ts go through t(), the rest use the plain
// label from PLAIN_LABELS in the current language.
import { i18n, t, type Key, type Lang } from '../i18n.svelte';
import { toneText, type ToneKey } from './tone';
import { PRINT_STRINGS, type PrintKey } from './print';

export type HelpSection = 'photo' | 'study' | 'color' | 'tattoo' | 'print';
export const HELP_SECTIONS: HelpSection[] = ['photo', 'study', 'color', 'tattoo', 'print'];

export type HelpEntry = { title: string; paras: string[] };
export type HelpItem = Record<Lang, HelpEntry>;

export const HELP_SECTION_TITLE: Record<HelpSection, Record<Lang, string>> = {
  photo: { ru: 'Фото', en: 'Photo', es: 'Foto' },
  study: { ru: 'Разбор', en: 'Study', es: 'Análisis' },
  color: { ru: 'Цвет', en: 'Colour', es: 'Color' },
  tattoo: { ru: 'Тату', en: 'Tattoo', es: 'Tatuaje' },
  print: { ru: 'Печать', en: 'Print', es: 'Imprimir' },
};

// Every placeholder is the label of a control that exists: taken from the interface
// dictionaries, so a renamed or removed button cannot linger in the help (test/help.test.ts).
const key = (k: Key) => () => t(k);
const tone = (k: ToneKey) => (lang: Lang) => toneText(lang, k);
const print = (k: PrintKey) => (lang: Lang) => PRINT_STRINGS[lang][k];
export const HELP_LABELS: Record<string, (lang: Lang) => string> = {
  open: key('start.open'), camera: key('start.camera'), newphoto: key('start.newPhoto'), photomode: key('mode.photo'),
  editor: key('edit.open'), crop: key('edit.tab.crop'), done: key('edit.done'), nocrop: key('edit.noCrop'),
  undo: key('top.undo'), proj: key('proj.title'), projfile: key('proj.file'),
  fit: key('stage.zoomFit'), study: key('mode.study'), values: key('tab.values'), levels: key('values.levels'),
  tags: key('hud.tags'), wipe: key('hud.wipe'), hold: key('hud.hold'),
  auto: tone('auto'), tone: tone('tone'), map: tone('map'), tag: tone('tag'),
  palette: key('tab.palette'), toA: key('card.toA'), toB: key('card.toB'), compare: key('cmp.title'), paints: key('art.paints'),
  minl: key('lin.minLine'), dist: key('tool.distance'), contrast: key('tool.contrast'),
  makepdf: print('pdf'), one: print('one'), overlap: print('overlap'), printmode: key('mode.print'),
  plab: tone('printTags'), pon: tone('printSheets'), pmap: tone('printMap'),
};

/** Replaces {name} placeholders in the current interface language. Unknown names are left as they are. */
export function fillPlaceholders(text: string): string {
  const lang = i18n.lang;
  return text.replace(/\{(\w+)\}/g, (m, name: string) => HELP_LABELS[name]?.(lang) ?? m);
}

/** The help sheet content in the current language, with placeholders resolved. */
export function helpContent(section: HelpSection) {
  const lang = i18n.lang;
  return HELP[section].map((item) => ({
    title: fillPlaceholders(item[lang].title),
    paras: item[lang].paras.map(fillPlaceholders),
  }));
}

export const HELP: Record<HelpSection, HelpItem[]> = 
{
  "photo": [
    {
      "ru": {
        "title": "Открыть фото и сохранить оригинал",
        "paras": [
          "Нажми «{open}» или «{camera}». Другое фото открывается в разделе «{photomode}» кнопкой «{newphoto}».",
          "Обрезка, яркость и тепло хранятся отдельно, сам файл не меняется. Последнее действие отменяет кнопка «{undo}» вверху.",
          "Черновик сохраняется сам, но только на этом устройстве. Для запасной копии открой «{proj}», сохрани проект и нажми «{projfile}» рядом с ним."
        ]
      },
      "en": {
        "title": "Open a photo and keep the original",
        "paras": [
          "Tap “{open}” or “{camera}”. To open another photo, go to “{photomode}” and tap “{newphoto}”.",
          "Crop, brightness and warmth are stored separately, so the file itself never changes. “{undo}” at the top takes back the last change.",
          "The draft saves itself, but only on this device. For a backup open “{proj}”, save the project and tap “{projfile}” next to it."
        ]
      },
      "es": {
        "title": "Abrir una foto y conservar el original",
        "paras": [
          "Toca «{open}» o «{camera}». Para abrir otra foto, ve a «{photomode}» y toca «{newphoto}».",
          "Recorte, brillo y calidez se guardan aparte: el archivo no cambia. «{undo}», arriba, deshace el último cambio.",
          "El borrador se guarda solo, pero únicamente en este dispositivo. Para una copia abre «{proj}», guarda el proyecto y toca «{projfile}» a su lado."
        ]
      }
    },
    {
      "ru": {
        "title": "Обрезать, не сбив размер",
        "paras": [
          "Нажми «{editor}», вкладку «{crop}», потяни углы рамки и нажми «{done}».",
          "Сантиметры сохраняются. Было 36 см, оставил 80 % ширины: стало 28,8 см.",
          "Чтобы вернуть срезанное, открой редактор снова, нажми «{nocrop}» и «{done}»."
        ]
      },
      "en": {
        "title": "Crop without losing the size",
        "paras": [
          "Tap “{editor}”, the “{crop}” tab, drag the corners and tap “{done}”.",
          "Centimetres are kept. 36 cm cropped to 80% of the width becomes 28.8 cm.",
          "To bring the cut part back, open the editor again, tap “{nocrop}” and “{done}”."
        ]
      },
      "es": {
        "title": "Recortar sin perder el tamaño",
        "paras": [
          "Toca «{editor}», la pestaña «{crop}», arrastra las esquinas y toca «{done}».",
          "Los centímetros se conservan. 36 cm recortados al 80 % del ancho pasan a 28,8 cm.",
          "Para recuperar lo cortado, abre de nuevo el editor, toca «{nocrop}» y «{done}»."
        ]
      }
    },
    {
      "ru": {
        "title": "Двигать и приближать рисунок",
        "paras": [
          "Два пальца увеличивают и двигают рисунок. На компьютере колесо увеличивает, а двигают средней кнопкой, пробелом с мышью, Shift с колесом или стрелками.",
          "Один палец работает инструментом: берёт цвет, выбирает тон или двигает лист.",
          "«{fit}» снова показывает рисунок целиком."
        ]
      },
      "en": {
        "title": "Move and zoom the artwork",
        "paras": [
          "Two fingers zoom and move the picture. On a computer the wheel zooms; move with the middle button, Space and drag, Shift and wheel, or the arrow keys.",
          "One finger works as the tool: it picks a colour, selects a tone or moves a sheet.",
          "“{fit}” shows the whole picture again."
        ]
      },
      "es": {
        "title": "Mover y ampliar el dibujo",
        "paras": [
          "Dos dedos amplían y mueven el dibujo. En el ordenador la rueda amplía; para mover usa el botón central, Espacio y arrastrar, Mayús con la rueda o las flechas.",
          "Un dedo es la herramienta: toma un color, elige un tono o mueve una hoja.",
          "«{fit}» vuelve a mostrar el dibujo entero."
        ]
      }
    }
  ],
  "study": [
    {
      "ru": {
        "title": "Разложить рисунок на тона",
        "paras": [
          "Открой «{study}», вид «{values}», и поставь «{levels}»: для начала хватит пяти.",
          "Граница проходит не там? Потяни ручку на гистограмме. «{auto}» отменит ручную настройку.",
          "Переключатель «{map}» красит соседние тона разными цветами. Фото остаётся прежним."
        ]
      },
      "en": {
        "title": "Split the artwork into tones",
        "paras": [
          "Open “{study}”, the “{values}” view, and set “{levels}”: five is enough to start.",
          "Boundary in the wrong place? Drag its handle on the histogram. “{auto}” undoes the manual setting.",
          "The “{map}” switch paints neighbouring tones in different colours. The photo stays as it was."
        ]
      },
      "es": {
        "title": "Separar el dibujo en tonos",
        "paras": [
          "Abre «{study}», la vista «{values}», y ajusta «{levels}»: cinco bastan para empezar.",
          "¿El límite no está bien? Arrastra su control en el histograma. «{auto}» anula el ajuste manual.",
          "El interruptor «{map}» pinta los tonos vecinos de colores distintos. La foto no cambia."
        ]
      }
    },
    {
      "ru": {
        "title": "Оставить на виду один тон",
        "paras": [
          "Коснись нужного места на рисунке или плашки на шкале. Остальные тона станут серыми.",
          "Коснись того же тона ещё раз, чтобы вернуть всё."
        ]
      },
      "en": {
        "title": "Isolate one tone",
        "paras": [
          "Tap a spot on the picture or a swatch on the scale. The other tones turn grey.",
          "Tap the same tone again to bring everything back."
        ]
      },
      "es": {
        "title": "Aislar un tono",
        "paras": [
          "Toca un punto del dibujo o una muestra de la escala. Los demás tonos quedan grises.",
          "Toca el mismo tono otra vez para recuperarlos."
        ]
      }
    },
    {
      "ru": {
        "title": "Подписать тона",
        "paras": [
          "Кнопка «{tags}» на рисунке показывает и прячет метки.",
          "Выбери тон на шкале и впиши своё в поле «{tag}».",
          "Метка закрыла важное место? Удержи её и перетащи."
        ]
      },
      "en": {
        "title": "Label the tones",
        "paras": [
          "The “{tags}” button on the picture shows and hides the tags.",
          "Select a tone on the scale and type your own text in “{tag}”.",
          "Tag covering something important? Hold it and drag it away."
        ]
      },
      "es": {
        "title": "Etiquetar los tonos",
        "paras": [
          "El botón «{tags}» sobre el dibujo muestra y oculta las marcas.",
          "Elige un tono en la escala y escribe tu texto en «{tag}».",
          "¿La marca tapa algo importante? Mantenla pulsada y arrástrala."
        ]
      }
    },
    {
      "ru": {
        "title": "Не спутать метку с площадью",
        "paras": [
          "«25%» на рисунке это твоя пометка. Её можно заменить любым словом.",
          "Строка «Занимает 22 % рисунка» показывает измеренную площадь тона.",
          "Ни то ни другое не говорит, как разводить краску. Разведение выбираешь ты: по краске, игле и коже."
        ]
      },
      "en": {
        "title": "Tag or area: do not mix them up",
        "paras": [
          "“25%” on the artwork is your own note. You can replace it with any word.",
          "“Covers 22% of the artwork” is the measured area of the tone.",
          "Neither tells you how to dilute ink. That is your call, based on the ink, the needle and the skin."
        ]
      },
      "es": {
        "title": "No confundir marca y área",
        "paras": [
          "«25%» en el dibujo es tu nota. Puedes cambiarla por cualquier palabra.",
          "«Ocupa 22 % del dibujo» es el área medida del tono.",
          "Ninguna indica cómo diluir la tinta. Eso lo decides tú según la tinta, la aguja y la piel."
        ]
      }
    },
    {
      "ru": {
        "title": "Сравнить с оригиналом",
        "paras": [
          "«{wipe}» включает шторку: слева оригинал, справа результат. Тяни её за круглую ручку.",
          "Нажми и держи «{hold}», чтобы на секунду увидеть исходник целиком."
        ]
      },
      "en": {
        "title": "Compare with the original",
        "paras": [
          "“{wipe}” turns on a divider: original on the left, result on the right. Drag its round handle.",
          "Press and hold “{hold}” to see the whole source for a moment."
        ]
      },
      "es": {
        "title": "Comparar con el original",
        "paras": [
          "«{wipe}» activa un divisor: original a la izquierda, resultado a la derecha. Arrastra su control redondo.",
          "Mantén pulsado «{hold}» para ver un momento la imagen de origen."
        ]
      }
    }
  ],
  "color": [
    {
      "ru": {
        "title": "Взять цвет с рисунка",
        "paras": [
          "Веди пальцем по рисунку: лупа покажет точное место.",
          "Отпусти палец. В карточке появятся код цвета, RGB и светлота L*.",
          "В «{palette}» уже собраны основные цвета. Процент на образце: примерная доля рисунка."
        ]
      },
      "en": {
        "title": "Pick a colour from the artwork",
        "paras": [
          "Slide a finger over the artwork: the loupe shows the exact spot.",
          "Lift the finger. The card shows the colour code, RGB and lightness L*.",
          "“{palette}” already holds the main colours. The percentage on a swatch is its approximate share of the artwork."
        ]
      },
      "es": {
        "title": "Tomar un color del dibujo",
        "paras": [
          "Desliza el dedo por el dibujo: la lupa muestra el punto exacto.",
          "Levanta el dedo. La ficha muestra el código, RGB y la claridad L*.",
          "«{palette}» ya reúne los colores principales. El porcentaje de la muestra es su parte aproximada del dibujo."
        ]
      }
    },
    {
      "ru": {
        "title": "Сравнить два цвета",
        "paras": [
          "Возьми первый цвет и нажми «{toA}».",
          "Возьми второй и нажми «{toB}».",
          "«{compare}» покажет их рядом и скажет, какой светлее. Чем больше разница L*, тем легче их различить в чёрно-белом."
        ]
      },
      "en": {
        "title": "Compare two colours",
        "paras": [
          "Pick the first colour and tap “{toA}”.",
          "Pick the second and tap “{toB}”.",
          "“{compare}” shows them side by side and tells which one is lighter. The bigger the L* difference, the easier they are to tell apart in black and white."
        ]
      },
      "es": {
        "title": "Comparar dos colores",
        "paras": [
          "Toma el primer color y toca «{toA}».",
          "Toma el segundo y toca «{toB}».",
          "«{compare}» los muestra juntos y dice cuál es más claro. Cuanto mayor la diferencia de L*, mejor se distinguen en blanco y negro."
        ]
      }
    },
    {
      "ru": {
        "title": "Подобрать смесь",
        "paras": [
          "Возьми цвет и открой «{paints}».",
          "Меняй части кнопками − и +, пока образцы не сойдутся.",
          "Результат приблизительный: экран и краска отличаются. Сделай пробный выкрас."
        ]
      },
      "en": {
        "title": "Find a mix",
        "paras": [
          "Pick a colour and open “{paints}”.",
          "Change the parts with − and + until the swatches match.",
          "The result is approximate: a screen is not ink. Make a test swatch."
        ]
      },
      "es": {
        "title": "Buscar una mezcla",
        "paras": [
          "Toma un color y abre «{paints}».",
          "Cambia las partes con − y + hasta que las muestras coincidan.",
          "El resultado es aproximado: la pantalla no es tinta. Haz una prueba."
        ]
      }
    }
  ],
  "tattoo": [
    {
      "ru": {
        "title": "Проверить тонкие линии",
        "paras": [
          "Впиши ширину рисунка в сантиметрах. Она общая с разделом «Печать».",
          "Открой «{minl}» и поставь толщину своей самой тонкой линии.",
          "Кружок на рисунке показывает её в масштабе, увеличенной в 10 раз."
        ]
      },
      "en": {
        "title": "Check the finest lines",
        "paras": [
          "Enter the artwork width in centimetres. The Print section uses the same value.",
          "Open “{minl}” and set your finest line thickness.",
          "The dot on the artwork shows it to scale, magnified 10 times."
        ]
      },
      "es": {
        "title": "Comprobar las líneas finas",
        "paras": [
          "Escribe el ancho del dibujo en centímetros. La sección Imprimir usa el mismo valor.",
          "Abre «{minl}» y ajusta el grosor de tu línea más fina.",
          "El punto sobre el dibujo la muestra a escala, ampliada 10 veces."
        ]
      }
    },
    {
      "ru": {
        "title": "Посмотреть издалека",
        "paras": [
          "Открой «{dist}» и выбери расстояние, например 2 метра.",
          "Детали слились? Упрости их или увеличь рисунок.",
          "«{contrast}» показывает те же места в тонах: соседние пятна должны отличаться."
        ]
      },
      "en": {
        "title": "View from a distance",
        "paras": [
          "Open “{dist}” and choose a distance, for example 2 metres.",
          "Details merging? Simplify them or make the artwork larger.",
          "“{contrast}” shows the same places in tones: neighbouring shapes should differ."
        ]
      },
      "es": {
        "title": "Ver a distancia",
        "paras": [
          "Abre «{dist}» y elige una distancia, por ejemplo 2 metros.",
          "¿Se funden los detalles? Simplifícalos o agranda el dibujo.",
          "«{contrast}» muestra las mismas zonas en tonos: las formas vecinas deben diferenciarse."
        ]
      }
    }
  ],
  "print": [
    {
      "ru": {
        "title": "Напечатать в настоящий размер",
        "paras": [
          "Открой «{printmode}» и впиши ширину рисунка в сантиметрах. Листы A4 разложатся сами.",
          "Нажми «{makepdf}» и отправь файл на принтер.",
          "В окне принтера поставь 100 % и выключи «По размеру страницы».",
          "Измерь линейку на первой странице. Должно быть ровно 100 мм. Если нет, меняй масштаб в принтере."
        ]
      },
      "en": {
        "title": "Print at real size",
        "paras": [
          "Open “{printmode}” and enter the artwork width in centimetres. The A4 sheets lay themselves out.",
          "Tap “{makepdf}” and send the file to the printer.",
          "In the printer window choose 100% and turn off “Fit to page”.",
          "Measure the ruler on the first page. It must be exactly 100 mm. If not, change the scale in the printer settings."
        ]
      },
      "es": {
        "title": "Imprimir a tamaño real",
        "paras": [
          "Abre «{printmode}» y escribe el ancho del dibujo en centímetros. Las hojas A4 se reparten solas.",
          "Toca «{makepdf}» y envía el archivo a la impresora.",
          "En la ventana de impresión elige 100 % y desactiva «Ajustar a la página».",
          "Mide la regla de la primera página. Debe medir 100 mm exactos. Si no, cambia la escala en la impresora."
        ]
      }
    },
    {
      "ru": {
        "title": "Склеить листы",
        "paras": [
          "«{overlap}» повторяет край рисунка на соседнем листе. Для начала оставь 10 мм.",
          "Наложи листы так, чтобы крестики совпали: это одна и та же точка рисунка.",
          "Порядок листов смотри на карте, она на первой странице."
        ]
      },
      "en": {
        "title": "Join the sheets",
        "paras": [
          "“{overlap}” repeats the edge of the artwork on the next sheet. Start with 10 mm.",
          "Lay the sheets so the crosses line up: they mark the same point of the artwork.",
          "The map on the first page shows the order of the sheets."
        ]
      },
      "es": {
        "title": "Unir las hojas",
        "paras": [
          "«{overlap}» repite el borde del dibujo en la hoja vecina. Empieza con 10 mm.",
          "Superpón las hojas hasta que coincidan las cruces: marcan el mismo punto del dibujo.",
          "El mapa de la primera página muestra el orden de las hojas."
        ]
      }
    },
    {
      "ru": {
        "title": "Сдвинуть лист или взять фрагмент",
        "paras": [
          "Тяни лист по рисунку пальцем. Стрелки двигают его на 1 мм.",
          "Лист не меняет ни рисунок, ни его размер. Резать лишнее надо в редакторе.",
          "Нужен только кусок? Выбери «{one}» и поставь лист на место."
        ]
      },
      "en": {
        "title": "Move a sheet or print a part",
        "paras": [
          "Drag the sheet over the artwork. The arrows move it by 1 mm.",
          "A sheet changes neither the artwork nor its size. To cut something off, use the editor.",
          "Need only a part? Choose “{one}” and put the sheet in place."
        ]
      },
      "es": {
        "title": "Mover una hoja o imprimir una parte",
        "paras": [
          "Arrastra la hoja sobre el dibujo. Las flechas la mueven 1 mm.",
          "La hoja no cambia el dibujo ni su tamaño. Para cortar usa el editor.",
          "¿Solo una parte? Elige «{one}» y coloca la hoja."
        ]
      }
    },
    {
      "ru": {
        "title": "Выбрать PDF или PNG",
        "paras": [
          "PDF нужен для печати в размер: сантиметры записаны в самом файле.",
          "PNG удобен для Procreate и переписки: кнопка «⤓ PNG» в разделах с фото сохраняет то, что на экране.",
          "Метки тонов на листы сами не попадают. Открой вид «{values}», перейди в «{printmode}» и в строке «{plab}» выбери «{pon}» или «{pmap}»."
        ]
      },
      "en": {
        "title": "Choose PDF or PNG",
        "paras": [
          "Use PDF to print at size: the centimetres are stored in the file.",
          "PNG suits Procreate and messages: the “⤓ PNG” button saves what is on screen.",
          "Tone tags are not printed by default. Open the “{values}” view, go to “{printmode}” and under “{plab}” choose “{pon}” or “{pmap}”."
        ]
      },
      "es": {
        "title": "Elegir PDF o PNG",
        "paras": [
          "PDF sirve para imprimir a tamaño real: los centímetros van en el archivo.",
          "PNG va bien para Procreate y mensajes: el botón «⤓ PNG» guarda lo que ves.",
          "Las marcas de tono no se imprimen solas. Abre la vista «{values}», ve a «{printmode}» y en «{plab}» elige «{pon}» o «{pmap}»."
        ]
      }
    }
  ]
}
;
