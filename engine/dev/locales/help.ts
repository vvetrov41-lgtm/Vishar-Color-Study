// Help sheet texts (RU / EN / ES) from the redesign source help.js.
// Texts are copied as they are. Placeholders like {open} are resolved at render time by
// fillPlaceholders(): keys that exist in locales/ru.ts go through t(), the rest use the plain
// label from PLAIN_LABELS in the current language.
import { i18n, t, type Key, type Lang } from '../i18n.svelte';
import { toneText, type ToneKey } from './tone';
import { PRINT_STRINGS, type PrintKey } from './print';
import { IOS_BUILD } from '../../src/core/appname';

export type HelpSection = 'photo' | 'study' | 'color' | 'tattoo' | 'print';
export const HELP_SECTIONS: HelpSection[] = ['photo', 'study', 'color', 'tattoo', 'print'];

export type HelpEntry = { title: string; paras: string[] };
export type HelpItem = Record<Lang, HelpEntry>;

export const HELP_SECTION_TITLE: Record<HelpSection, Record<Lang, string>> = {
  photo: { ru: 'Фото', en: 'Photo', es: 'Foto', tr: 'Fotoğraf', de: 'Foto', pt: 'Foto', ko: '사진', ja: '写真', fr: 'Photo', it: 'Foto' },
  study: { ru: 'Разбор', en: 'Study', es: 'Análisis', tr: 'Analiz', de: 'Analyse', pt: 'Análise', ko: '분석', ja: '分析', fr: 'Analyse', it: 'Analisi' },
  color: { ru: 'Цвет', en: 'Colour', es: 'Color', tr: 'Renk', de: 'Farbe', pt: 'Cor', ko: '색', ja: '色', fr: 'Couleur', it: 'Colore' },
  tattoo: { ru: 'Тату', en: 'Tattoo', es: 'Tatuaje', tr: 'Dövme', de: 'Tattoo', pt: 'Tattoo', ko: '타투', ja: 'タトゥー', fr: 'Tattoo', it: 'Tattoo' },
  print: { ru: 'Печать', en: 'Print', es: 'Imprimir', tr: 'Yazdır', de: 'Drucken', pt: 'Imprimir', ko: '인쇄', ja: '印刷', fr: 'Imprimer', it: 'Stampa' },
};

// Every placeholder is the label of a control that exists: taken from the interface
// dictionaries, so a renamed or removed button cannot linger in the help (test/help.test.ts).
const key = (k: Key) => () => t(k);
const tone = (k: ToneKey) => (lang: Lang) => toneText(lang, k);
const print = (k: PrintKey) => (lang: Lang) => PRINT_STRINGS[lang][k];
export const HELP_LABELS: Record<string, (lang: Lang) => string> = {
  open: key('start.open'), camera: key('start.camera'), newphoto: key('start.newPhoto'), photomode: key('mode.photo'),
  editor: key('mode.edit'), crop: key('edit.tab.crop'), done: key('edit.done'), nocrop: key('edit.noCrop'),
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
  // The catalogue-mixing lesson links to a feature not included in native v1.
  return HELP[section].filter((item) => !IOS_BUILD || !item[lang].paras.some((p) => p.includes('{paints}'))).map((item) => ({
    title: fillPlaceholders(item[lang].title),
    paras: item[lang].paras.map(fillPlaceholders),
  }));
}

export const HELP: Record<HelpSection, HelpItem[]> = {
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
      },
      "tr": {
        "title": "Fotoğraf aç, orijinali koru",
        "paras": [
          "“{open}” ya da “{camera}” düğmesine dokun. Başka bir fotoğraf açmak için “{photomode}” bölümüne geç ve “{newphoto}” düğmesine dokun.",
          "Kırpma, parlaklık ve sıcaklık ayrı saklanır, dosyanın kendisi hiç değişmez. Üstteki “{undo}” son değişikliği geri alır.",
          "Taslak kendiliğinden kaydedilir ama yalnızca bu cihazda. Yedek için “{proj}” bölümünü aç, projeyi kaydet ve yanındaki “{projfile}” düğmesine dokun."
        ]
      },
      "de": {
        "title": "Foto öffnen, Original behalten",
        "paras": [
          "Tippe auf „{open}“ oder „{camera}“. Um ein anderes Foto zu öffnen, gehe zu „{photomode}“ und tippe auf „{newphoto}“.",
          "Zuschnitt, Helligkeit und Wärme werden getrennt gespeichert, die Datei selbst ändert sich nie. „{undo}“ oben nimmt die letzte Änderung zurück.",
          "Der Entwurf speichert sich selbst, aber nur auf diesem Gerät. Für eine Sicherung öffne „{proj}“, speichere das Projekt und tippe daneben auf „{projfile}“."
        ]
      },
      "pt": {
        "title": "Abra uma foto e preserve o original",
        "paras": [
          "Toque em “{open}” ou “{camera}”. Para abrir outra foto, vá em “{photomode}” e toque em “{newphoto}”.",
          "Corte, brilho e calor são guardados à parte, então o arquivo nunca muda. “{undo}” no topo desfaz a última alteração.",
          "O rascunho se salva sozinho, mas só neste aparelho. Para ter um backup, abra “{proj}”, salve o projeto e toque em “{projfile}” ao lado dele."
        ]
      },
      "ko": {
        "title": "사진을 열고 원본 지키기",
        "paras": [
          "“{open}” 또는 “{camera}”를 탭하세요. 다른 사진은 “{photomode}”에서 “{newphoto}”를 탭하세요.",
          "자르기, 밝기, 따뜻함은 따로 저장되어 파일은 바뀌지 않습니다. 위의 “{undo}”로 마지막 변경을 되돌립니다.",
          "임시 저장은 자동이지만 이 기기에만 남습니다. 백업하려면 “{proj}”를 열어 프로젝트를 저장하고 옆의 “{projfile}”을 탭하세요."
        ]
      },
      "ja": {
        "title": "写真を開き、元を残す",
        "paras": [
          "「{open}」か「{camera}」をタップします。別の写真は「{photomode}」で「{newphoto}」をタップします。",
          "切り抜き、明るさ、暖かみは別に保存するので、ファイルは変わりません。上の「{undo}」で直前の変更を戻します。",
          "下書きは自動保存されますが、この端末だけです。バックアップは「{proj}」を開いて保存し、横の「{projfile}」をタップします。"
        ]
      },
      "fr": {
        "title": "Ouvrir une photo et garder l’original",
        "paras": [
          "Touche « {open} » ou « {camera} ». Pour ouvrir une autre photo, va dans « {photomode} » et touche « {newphoto} ».",
          "Recadrage, luminosité et chaleur sont enregistrés à part, le fichier ne change jamais. « {undo} » en haut annule la dernière modification.",
          "Le brouillon s’enregistre seul, mais sur cet appareil uniquement. Pour une sauvegarde, ouvre « {proj} », enregistre le projet et touche « {projfile} » à côté."
        ]
      },
      "it": {
        "title": "Apri una foto e conserva l’originale",
        "paras": [
          "Tocca “{open}” o “{camera}”. Per aprire un’altra foto vai in “{photomode}” e tocca “{newphoto}”.",
          "Ritaglio, luminosità e calore sono salvati a parte, il file non cambia mai. “{undo}” in alto annulla l’ultima modifica.",
          "La bozza si salva da sola, ma solo su questo dispositivo. Per una copia apri “{proj}”, salva il progetto e tocca “{projfile}” accanto."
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
      },
      "tr": {
        "title": "Boyutu kaybetmeden kırp",
        "paras": [
          "“{editor}” düğmesine dokun, “{crop}” sekmesinde köşeleri sürükle ve “{done}” de.",
          "Santimetreler korunur. 36 cm genişlik %80’e kırpılırsa 28,8 cm olur.",
          "Kesilen kısmı geri getirmek için düzenleyiciyi yeniden aç, “{nocrop}” ve ardından “{done}” düğmesine dokun."
        ]
      },
      "de": {
        "title": "Zuschneiden ohne Größenverlust",
        "paras": [
          "Tippe auf „{editor}“, Reiter „{crop}“, ziehe die Ecken und tippe auf „{done}“.",
          "Die Zentimeter bleiben erhalten. 36 cm auf 80 % Breite beschnitten ergibt 28,8 cm.",
          "Um den weggeschnittenen Teil zurückzuholen, öffne den Editor erneut, tippe auf „{nocrop}“ und „{done}“."
        ]
      },
      "pt": {
        "title": "Corte sem perder o tamanho",
        "paras": [
          "Toque em “{editor}”, na aba “{crop}”, arraste os cantos e toque em “{done}”.",
          "Os centímetros são mantidos. 36 cm cortados para 80% da largura viram 28,8 cm.",
          "Para recuperar a parte cortada, abra o editor de novo, toque em “{nocrop}” e em “{done}”."
        ]
      },
      "ko": {
        "title": "크기를 유지하며 자르기",
        "paras": [
          "“{editor}”의 “{crop}” 탭에서 모서리를 끌고 “{done}”를 탭하세요.",
          "센티미터는 유지됩니다. 36 cm를 너비 80%로 자르면 28.8 cm가 됩니다.",
          "잘린 부분을 되살리려면 편집기를 다시 열고 “{nocrop}”, “{done}”를 차례로 탭하세요."
        ]
      },
      "ja": {
        "title": "サイズを保ったまま切り抜く",
        "paras": [
          "「{editor}」の「{crop}」タブで角をドラッグし、「{done}」をタップします。",
          "cmは保たれます。36 cmを幅80%に切り抜くと28.8 cmになります。",
          "切った部分を戻すには、エディターを開き直して「{nocrop}」と「{done}」をタップします。"
        ]
      },
      "fr": {
        "title": "Recadrer sans perdre la taille",
        "paras": [
          "Touche « {editor} », l’onglet « {crop} », tire les coins et touche « {done} ».",
          "Les centimètres sont conservés. 36 cm recadrés à 80 % de la largeur font 28,8 cm.",
          "Pour récupérer la partie coupée, rouvre l’éditeur, touche « {nocrop} » puis « {done} »."
        ]
      },
      "it": {
        "title": "Ritaglia senza perdere la misura",
        "paras": [
          "Tocca “{editor}”, la scheda “{crop}”, trascina gli angoli e tocca “{done}”.",
          "I centimetri si conservano. 36 cm ritagliati all’80% della larghezza diventano 28,8 cm.",
          "Per recuperare la parte tagliata riapri l’editor, tocca “{nocrop}” e “{done}”."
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
      },
      "tr": {
        "title": "Resmi taşı ve yakınlaştır",
        "paras": [
          "İki parmak yakınlaştırır ve resmi taşır. Bilgisayarda fare tekerleği yakınlaştırır; orta tuşla, Boşluk ve sürükleyerek, Shift ve tekerlekle ya da ok tuşlarıyla taşınır.",
          "Tek parmak araç gibi çalışır: renk seçer, ton seçer ya da sayfayı taşır.",
          "“{fit}” resmin tamamını yeniden gösterir."
        ]
      },
      "de": {
        "title": "Motiv verschieben und zoomen",
        "paras": [
          "Zwei Finger zoomen und verschieben das Bild. Am Computer zoomt das Mausrad; verschieben mit mittlerer Taste, Leertaste und Ziehen, Shift und Rad oder den Pfeiltasten.",
          "Ein Finger arbeitet als Werkzeug: Er nimmt eine Farbe auf, wählt einen Ton oder verschiebt ein Blatt.",
          "„{fit}“ zeigt wieder das ganze Bild."
        ]
      },
      "pt": {
        "title": "Mover e ampliar a arte",
        "paras": [
          "Dois dedos ampliam e movem a imagem. No computador, a roda amplia; mova com o botão do meio, Espaço e arrastar, Shift e roda, ou as setas.",
          "Um dedo funciona como a ferramenta: pega uma cor, seleciona um tom ou move uma folha.",
          "“{fit}” mostra a imagem inteira de novo."
        ]
      },
      "ko": {
        "title": "그림 이동과 확대",
        "paras": [
          "두 손가락으로 확대·이동합니다. 컴퓨터에서는 휠로 확대하고, 가운데 버튼, Space+드래그, Shift+휠, 화살표 키로 이동합니다.",
          "한 손가락은 도구로 작동합니다: 색 뽑기, 톤 선택, 용지 이동.",
          "“{fit}”으로 전체 그림을 다시 봅니다."
        ]
      },
      "ja": {
        "title": "画像の移動と拡大",
        "paras": [
          "2本指で拡大と移動。パソコンはホイールで拡大し、中ボタン、スペース＋ドラッグ、Shift＋ホイール、矢印キーで移動します。",
          "1本指はツールとして働きます。色を拾う、階調を選ぶ、用紙を動かす。",
          "「{fit}」で全体表示に戻ります。"
        ]
      },
      "fr": {
        "title": "Déplacer et agrandir le visuel",
        "paras": [
          "Deux doigts zooment et déplacent l’image. Sur ordinateur la molette zoome ; déplace avec le bouton du milieu, Espace et glisser, Maj et molette, ou les flèches.",
          "Un seul doigt sert d’outil : il prend une couleur, choisit un ton ou déplace une feuille.",
          "« {fit} » montre de nouveau toute l’image."
        ]
      },
      "it": {
        "title": "Sposta e ingrandisci l’immagine",
        "paras": [
          "Due dita ingrandiscono e spostano. Al computer la rotella zooma; sposta con il tasto centrale, Spazio e trascina, Maiusc e rotella o le frecce.",
          "Un dito fa da strumento: prende un colore, seleziona un tono o sposta un foglio.",
          "“{fit}” mostra di nuovo tutta l’immagine."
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
      },
      "tr": {
        "title": "Resmi tonlara ayır",
        "paras": [
          "“{study}” bölümünü, “{values}” görünümünü aç ve “{levels}” sayısını ayarla: başlamak için beş yeter.",
          "Sınır yanlış yerde mi? Histogramdaki tutamacını sürükle. “{auto}” elle ayarı geri alır.",
          "“{map}” anahtarı komşu tonları farklı renklere boyar. Fotoğraf olduğu gibi kalır."
        ]
      },
      "de": {
        "title": "Motiv in Töne zerlegen",
        "paras": [
          "Öffne „{study}“, Ansicht „{values}“, und stelle „{levels}“ ein: Fünf reichen zum Start.",
          "Grenze an der falschen Stelle? Zieh ihren Griff im Histogramm. „{auto}“ nimmt die Handeinstellung zurück.",
          "Der Schalter „{map}“ färbt benachbarte Töne unterschiedlich. Das Foto bleibt wie es war."
        ]
      },
      "pt": {
        "title": "Divida a arte em tons",
        "paras": [
          "Abra “{study}”, a visão “{values}”, e defina “{levels}”: cinco bastam para começar.",
          "Divisa no lugar errado? Arraste a alça no histograma. “{auto}” desfaz o ajuste manual.",
          "A opção “{map}” pinta tons vizinhos com cores diferentes. A foto continua como era."
        ]
      },
      "ko": {
        "title": "그림을 톤으로 나누기",
        "paras": [
          "“{study}”의 “{values}” 보기를 열고 “{levels}”를 정하세요. 처음엔 5면 충분합니다.",
          "경계가 어긋났나요? 히스토그램의 손잡이를 끄세요. “{auto}”가 수동 설정을 취소합니다.",
          "“{map}”으로 바꾸면 이웃 톤을 다른 색으로 칠합니다. 사진은 그대로입니다."
        ]
      },
      "ja": {
        "title": "画像を階調に分ける",
        "paras": [
          "「{study}」の「{values}」を開き、「{levels}」を設定します。最初は5で十分です。",
          "境目がずれていますか？ヒストグラムのハンドルをドラッグします。「{auto}」で手動設定を取り消します。",
          "「{map}」に切り替えると隣の階調が違う色になります。写真はそのままです。"
        ]
      },
      "fr": {
        "title": "Découpe le visuel en tons",
        "paras": [
          "Ouvre « {study} », la vue « {values} », et règle « {levels} » : cinq suffisent pour commencer.",
          "Une limite mal placée ? Fais glisser sa poignée sur l’histogramme. « {auto} » annule le réglage manuel.",
          "L’option « {map} » colore différemment les tons voisins. La photo reste telle quelle."
        ]
      },
      "it": {
        "title": "Dividi l’immagine in toni",
        "paras": [
          "Apri “{study}”, la vista “{values}”, e imposta “{levels}”: cinque bastano per iniziare.",
          "Confine nel posto sbagliato? Trascina la sua maniglia sull’istogramma. “{auto}” annulla la modifica manuale.",
          "L’opzione “{map}” colora diversamente i toni vicini. La foto resta com’era."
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
      },
      "tr": {
        "title": "Tek bir tonu ayır",
        "paras": [
          "Resimde bir noktaya ya da ölçekte bir örneğe dokun. Diğer tonlar grileşir.",
          "Her şeyi geri getirmek için aynı tona tekrar dokun."
        ]
      },
      "de": {
        "title": "Einen Ton freistellen",
        "paras": [
          "Tippe auf eine Stelle im Bild oder ein Feld der Skala. Die anderen Töne werden grau.",
          "Nochmal auf denselben Ton tippen, um alles zurückzuholen."
        ]
      },
      "pt": {
        "title": "Isolar um tom",
        "paras": [
          "Toque em um ponto da imagem ou em uma amostra da escala. Os outros tons ficam cinza.",
          "Toque no mesmo tom outra vez para trazer tudo de volta."
        ]
      },
      "ko": {
        "title": "한 톤만 보기",
        "paras": [
          "그림의 지점이나 척도의 견본을 탭하세요. 다른 톤은 회색이 됩니다.",
          "같은 톤을 다시 탭하면 모두 돌아옵니다."
        ]
      },
      "ja": {
        "title": "1つの階調だけ見る",
        "paras": [
          "画像の場所かスケールの色をタップします。ほかの階調は灰色になります。",
          "同じ階調をもう一度タップすると戻ります。"
        ]
      },
      "fr": {
        "title": "Isoler un ton",
        "paras": [
          "Touche un endroit de l’image ou une case de l’échelle. Les autres tons passent en gris.",
          "Touche à nouveau le même ton pour tout revoir."
        ]
      },
      "it": {
        "title": "Isola un tono",
        "paras": [
          "Tocca un punto dell’immagine o un campione della scala. Gli altri toni diventano grigi.",
          "Tocca di nuovo lo stesso tono per rivedere tutto."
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
      },
      "tr": {
        "title": "Tonları etiketle",
        "paras": [
          "Resimdeki “{tags}” düğmesi etiketleri gösterir ve gizler.",
          "Ölçekte bir ton seç ve “{tag}” alanına kendi metnini yaz.",
          "Etiket önemli bir yeri mi kapatıyor? Basılı tutup kenara sürükle."
        ]
      },
      "de": {
        "title": "Töne markieren",
        "paras": [
          "Der Knopf „{tags}“ im Bild zeigt und verbirgt die Markierungen.",
          "Wähle einen Ton auf der Skala und gib bei „{tag}“ deinen eigenen Text ein.",
          "Verdeckt eine Markierung etwas Wichtiges? Gedrückt halten und wegziehen."
        ]
      },
      "pt": {
        "title": "Etiquetar os tons",
        "paras": [
          "O botão “{tags}” sobre a imagem mostra e esconde as etiquetas.",
          "Selecione um tom na escala e escreva seu texto em “{tag}”.",
          "A etiqueta cobre algo importante? Segure e arraste para longe."
        ]
      },
      "ko": {
        "title": "톤에 태그 달기",
        "paras": [
          "그림 위 “{tags}” 버튼으로 태그를 보이고 숨깁니다.",
          "척도에서 톤을 고르고 “{tag}”에 글자를 입력하세요.",
          "태그가 중요한 곳을 가리나요? 길게 눌러 옮기세요."
        ]
      },
      "ja": {
        "title": "階調にタグを付ける",
        "paras": [
          "画像上の「{tags}」ボタンでタグを表示、非表示にします。",
          "スケールで階調を選び、「{tag}」に文字を入力します。",
          "タグが大事な所を隠す時は、長押しして移動します。"
        ]
      },
      "fr": {
        "title": "Étiqueter les tons",
        "paras": [
          "Le bouton « {tags} » sur l’image affiche ou masque les étiquettes.",
          "Choisis un ton dans l’échelle et saisis ton texte dans « {tag} ».",
          "Une étiquette cache un détail ? Maintiens-la et déplace-la."
        ]
      },
      "it": {
        "title": "Etichetta i toni",
        "paras": [
          "Il pulsante “{tags}” sull’immagine mostra e nasconde le etichette.",
          "Seleziona un tono nella scala e scrivi il tuo testo in “{tag}”.",
          "L’etichetta copre qualcosa di importante? Tienila premuta e trascinala via."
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
      },
      "tr": {
        "title": "Etiket ve alan: karıştırma",
        "paras": [
          "Resimdeki “25%” senin kendi notundur. Yerine istediğin kelimeyi yazabilirsin.",
          "“Resmin %22’sini kaplıyor” tonun ölçülen alanıdır.",
          "İkisi de mürekkebin nasıl seyreltileceğini söylemez. O karar sana ait: mürekkebe, iğneye ve deriye göre."
        ]
      },
      "de": {
        "title": "Markierung oder Fläche: nicht verwechseln",
        "paras": [
          "„25%“ im Bild ist deine eigene Notiz. Du kannst sie durch jedes Wort ersetzen.",
          "„Bedeckt 22 % des Bildes“ ist die gemessene Fläche des Tons.",
          "Beides sagt nicht, wie man Tinte verdünnt. Das entscheidest du nach Tinte, Nadel und Haut."
        ]
      },
      "pt": {
        "title": "Etiqueta ou área: não confunda",
        "paras": [
          "“25%” na arte é uma anotação sua. Você pode trocar por qualquer palavra.",
          "“Cobre 22% da arte” é a área medida do tom.",
          "Nenhum dos dois diz como diluir a tinta. Essa decisão é sua, conforme a tinta, a agulha e a pele."
        ]
      },
      "ko": {
        "title": "태그와 면적을 헷갈리지 않기",
        "paras": [
          "그림의 “25%”는 직접 쓴 메모입니다. 원하는 단어로 바꿀 수 있습니다.",
          "“그림의 22%”는 측정한 톤 면적입니다.",
          "둘 다 잉크 희석 방법을 알려 주지 않습니다. 잉크, 바늘, 피부를 보고 직접 정하세요."
        ]
      },
      "ja": {
        "title": "タグと面積を混同しない",
        "paras": [
          "画像の「25%」はあなたのメモです。好きな言葉に変えられます。",
          "「画像の22%」は階調の実測面積です。",
          "どちらもインクの希釈方法は示しません。インク、針、肌に応じて自分で決めてください。"
        ]
      },
      "fr": {
        "title": "Étiquette ou surface : ne pas confondre",
        "paras": [
          "« 25% » sur le visuel est ta note. Tu peux mettre le mot que tu veux.",
          "« Couvre 22% du visuel » est la surface mesurée du ton.",
          "Aucun des deux ne dit comment diluer l’encre. C’est à toi de décider selon l’encre, l’aiguille et la peau."
        ]
      },
      "it": {
        "title": "Etichetta o area: non confonderle",
        "paras": [
          "“25%” sull’immagine è un appunto tuo. Puoi sostituirlo con qualsiasi parola.",
          "“Copre il 22% dell’immagine” è l’area misurata del tono.",
          "Nessuno dei due dice come diluire l’inchiostro. Lo decidi tu, in base a inchiostro, ago e pelle."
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
      },
      "tr": {
        "title": "Orijinalle karşılaştır",
        "paras": [
          "“{wipe}” bir ayırıcı açar: solda orijinal, sağda sonuç. Yuvarlak tutamacını sürükle.",
          "Kaynağın tamamını bir an görmek için “{hold}” düğmesini basılı tut."
        ]
      },
      "de": {
        "title": "Mit dem Original vergleichen",
        "paras": [
          "„{wipe}“ schaltet eine Trennlinie ein: links Original, rechts Ergebnis. Zieh den runden Griff.",
          "Halte „{hold}“ gedrückt, um kurz die ganze Vorlage zu sehen."
        ]
      },
      "pt": {
        "title": "Comparar com o original",
        "paras": [
          "“{wipe}” liga um divisor: original à esquerda, resultado à direita. Arraste o botão redondo.",
          "Pressione e segure “{hold}” para ver o original inteiro por um momento."
        ]
      },
      "ko": {
        "title": "원본과 비교",
        "paras": [
          "“{wipe}”는 구분선을 켭니다. 왼쪽 원본, 오른쪽 결과. 둥근 손잡이를 끄세요.",
          "“{hold}”를 길게 누르면 원본 전체가 잠시 보입니다."
        ]
      },
      "ja": {
        "title": "元と比較",
        "paras": [
          "「{wipe}」で区切り線を表示します。左が元、右が結果。丸いハンドルをドラッグします。",
          "「{hold}」を長押しすると元の画像全体が一時的に見えます。"
        ]
      },
      "fr": {
        "title": "Comparer avec l’original",
        "paras": [
          "« {wipe} » active un séparateur : original à gauche, résultat à droite. Fais glisser sa poignée ronde.",
          "Maintiens « {hold} » pour voir un instant toute la source."
        ]
      },
      "it": {
        "title": "Confronta con l’originale",
        "paras": [
          "“{wipe}” attiva un divisore: originale a sinistra, risultato a destra. Trascina la maniglia tonda.",
          "Tieni premuto “{hold}” per vedere un attimo tutta la sorgente."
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
      },
      "tr": {
        "title": "Resimden renk al",
        "paras": [
          "Parmağını resmin üzerinde kaydır: büyüteç tam noktayı gösterir.",
          "Parmağını kaldır. Kartta renk kodu, RGB ve açıklık L* görünür.",
          "“{palette}” ana renkleri zaten tutar. Örnekteki yüzde, rengin resimdeki yaklaşık payıdır."
        ]
      },
      "de": {
        "title": "Farbe aus dem Motiv aufnehmen",
        "paras": [
          "Fahre mit dem Finger über das Motiv: Die Lupe zeigt die genaue Stelle.",
          "Hebe den Finger. Die Karte zeigt Farbcode, RGB und Helligkeit L*.",
          "„{palette}“ enthält schon die Hauptfarben. Die Prozentzahl auf einem Feld ist der ungefähre Anteil im Motiv."
        ]
      },
      "pt": {
        "title": "Pegue uma cor da arte",
        "paras": [
          "Deslize o dedo sobre a arte: a lupa mostra o ponto exato.",
          "Levante o dedo. O cartão mostra o código da cor, o RGB e a luminosidade L*.",
          "“{palette}” já reúne as cores principais. A porcentagem de uma amostra é sua parte aproximada da arte."
        ]
      },
      "ko": {
        "title": "그림에서 색 뽑기",
        "paras": [
          "그림 위에서 손가락을 움직이면 돋보기가 정확한 지점을 보여 줍니다.",
          "손가락을 떼면 카드에 색 코드, RGB, 밝기 L*가 나옵니다.",
          "“{palette}”에는 주요 색이 이미 있습니다. 견본의 %는 그림에서의 대략적인 비율입니다."
        ]
      },
      "ja": {
        "title": "画像から色を拾う",
        "paras": [
          "画像の上で指を滑らせると、ルーペが正確な点を示します。",
          "指を離すと、カードにカラーコード、RGB、明るさL*が出ます。",
          "「{palette}」には主な色がすでに入っています。色見本の％は画像内のおおよその割合です。"
        ]
      },
      "fr": {
        "title": "Prendre une couleur du visuel",
        "paras": [
          "Fais glisser un doigt sur le visuel : la loupe montre le point exact.",
          "Lève le doigt. La fiche affiche le code couleur, le RGB et la clarté L*.",
          "« {palette} » contient déjà les couleurs principales. Le pourcentage d’une pastille est sa part approximative du visuel."
        ]
      },
      "it": {
        "title": "Prendi un colore dall’immagine",
        "paras": [
          "Fai scorrere un dito sull’immagine: la lente mostra il punto esatto.",
          "Alza il dito. La scheda mostra codice colore, RGB e chiarezza L*.",
          "“{palette}” contiene già i colori principali. La percentuale di un campione è la sua quota approssimativa dell’immagine."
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
      },
      "tr": {
        "title": "İki rengi karşılaştır",
        "paras": [
          "İlk rengi seç ve “{toA}” de.",
          "İkincisini seç ve “{toB}” de.",
          "“{compare}” ikisini yan yana gösterir ve hangisinin daha açık olduğunu söyler. L* farkı ne kadar büyükse siyah beyazda o kadar kolay ayrılır."
        ]
      },
      "de": {
        "title": "Zwei Farben vergleichen",
        "paras": [
          "Nimm die erste Farbe auf und tippe auf „{toA}“.",
          "Nimm die zweite auf und tippe auf „{toB}“.",
          "„{compare}“ zeigt sie nebeneinander und sagt, welche heller ist. Je größer der L*-Unterschied, desto leichter sind sie in Schwarzweiß zu trennen."
        ]
      },
      "pt": {
        "title": "Compare duas cores",
        "paras": [
          "Pegue a primeira cor e toque em “{toA}”.",
          "Pegue a segunda e toque em “{toB}”.",
          "“{compare}” mostra as duas lado a lado e diz qual é mais clara. Quanto maior a diferença de L*, mais fácil distingui-las em preto e branco."
        ]
      },
      "ko": {
        "title": "두 색 비교",
        "paras": [
          "첫 색을 뽑고 “{toA}”를 탭하세요.",
          "두 번째 색을 뽑고 “{toB}”를 탭하세요.",
          "“{compare}”는 두 색을 나란히 놓고 어느 쪽이 밝은지 알려 줍니다. L* 차이가 클수록 흑백에서 구별하기 쉽습니다."
        ]
      },
      "ja": {
        "title": "2色を比較する",
        "paras": [
          "1色目を拾い「{toA}」をタップします。",
          "2色目を拾い「{toB}」をタップします。",
          "「{compare}」で2色を並べ、どちらが明るいかを示します。L*の差が大きいほど白黒で見分けやすくなります。"
        ]
      },
      "fr": {
        "title": "Comparer deux couleurs",
        "paras": [
          "Prends la première couleur et touche « {toA} ».",
          "Prends la seconde et touche « {toB} ».",
          "« {compare} » les montre côte à côte et dit laquelle est plus claire. Plus l’écart de L* est grand, plus elles se distinguent en noir et blanc."
        ]
      },
      "it": {
        "title": "Confronta due colori",
        "paras": [
          "Prendi il primo colore e tocca “{toA}”.",
          "Prendi il secondo e tocca “{toB}”.",
          "“{compare}” li affianca e dice quale è più chiaro. Più è grande la differenza di L*, più si distinguono in bianco e nero."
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
      },
      "tr": {
        "title": "Karışım bul",
        "paras": [
          "Bir renk seç ve “{paints}” bölümünü aç.",
          "Örnekler eşleşene kadar payları − ve + ile değiştir.",
          "Sonuç yaklaşıktır: ekran mürekkep değildir. Bir deneme örneği yap."
        ]
      },
      "de": {
        "title": "Mischung finden",
        "paras": [
          "Nimm eine Farbe auf und öffne „{paints}“.",
          "Ändere die Teile mit − und +, bis die Felder übereinstimmen.",
          "Das Ergebnis ist eine Näherung: Ein Bildschirm ist keine Tinte. Mach eine Probe."
        ]
      },
      "pt": {
        "title": "Achar uma mistura",
        "paras": [
          "Pegue uma cor e abra “{paints}”.",
          "Mude as partes com − e + até as amostras coincidirem.",
          "O resultado é aproximado: tela não é tinta. Faça uma amostra de teste."
        ]
      },
      "ko": {
        "title": "배합 찾기",
        "paras": [
          "색을 뽑고 “{paints}”를 여세요.",
          "견본이 맞을 때까지 −와 +로 비율을 바꾸세요.",
          "결과는 근사치입니다. 화면은 물감이 아니니 시험 칠을 하세요."
        ]
      },
      "ja": {
        "title": "混色を探す",
        "paras": [
          "色を拾って「{paints}」を開きます。",
          "色見本が合うまで −と＋で比率を変えます。",
          "結果は目安です。画面は絵具ではないので試し塗りをしてください。"
        ]
      },
      "fr": {
        "title": "Trouver un mélange",
        "paras": [
          "Prends une couleur et ouvre « {paints} ».",
          "Change les parts avec − et + jusqu’à ce que les pastilles concordent.",
          "Le résultat est approximatif : un écran n’est pas de la peinture. Fais un essai."
        ]
      },
      "it": {
        "title": "Trova una miscela",
        "paras": [
          "Prendi un colore e apri “{paints}”.",
          "Cambia le parti con − e + finché i campioni coincidono.",
          "Il risultato è approssimativo: uno schermo non è colore. Fai un campione di prova."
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
      },
      "tr": {
        "title": "En ince çizgileri kontrol et",
        "paras": [
          "Resim genişliğini santimetre olarak gir. Yazdır bölümü aynı değeri kullanır.",
          "“{minl}” alanını aç ve en ince çizgi kalınlığını ayarla.",
          "Resimdeki nokta onu ölçekli olarak, 10 kat büyütülmüş gösterir."
        ]
      },
      "de": {
        "title": "Die feinsten Linien prüfen",
        "paras": [
          "Gib die Motivbreite in Zentimetern ein. Der Bereich Drucken nutzt denselben Wert.",
          "Öffne „{minl}“ und stelle deine dünnste Linienstärke ein.",
          "Der Punkt im Motiv zeigt sie maßstäblich, 10-fach vergrößert."
        ]
      },
      "pt": {
        "title": "Confira as linhas mais finas",
        "paras": [
          "Informe a largura da arte em centímetros. A seção Imprimir usa o mesmo valor.",
          "Abra “{minl}” e defina a espessura da sua linha mais fina.",
          "O ponto sobre a arte mostra essa espessura em escala, ampliada 10 vezes."
        ]
      },
      "ko": {
        "title": "가장 가는 선 확인",
        "paras": [
          "그림 너비를 cm로 입력하세요. 인쇄 섹션도 같은 값을 씁니다.",
          "“{minl}”을 열고 가장 가는 선 굵기를 정하세요.",
          "그림 위의 점이 그 굵기를 10배 확대해 보여 줍니다."
        ]
      },
      "ja": {
        "title": "一番細い線を確認",
        "paras": [
          "画像の幅をcmで入力します。印刷セクションも同じ値を使います。",
          "「{minl}」を開き、一番細い線の太さを設定します。",
          "画像上の点がその太さを10倍に拡大して示します。"
        ]
      },
      "fr": {
        "title": "Vérifier les traits les plus fins",
        "paras": [
          "Saisis la largeur du visuel en centimètres. La section Imprimer utilise la même valeur.",
          "Ouvre « {minl} » et règle l’épaisseur de ton trait le plus fin.",
          "Le point sur le visuel la montre à l’échelle, agrandie 10 fois."
        ]
      },
      "it": {
        "title": "Controlla le linee più sottili",
        "paras": [
          "Inserisci la larghezza in centimetri. La sezione Stampa usa lo stesso valore.",
          "Apri “{minl}” e imposta lo spessore della tua linea più sottile.",
          "Il punto sull’immagine lo mostra in scala, ingrandito 10 volte."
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
      },
      "tr": {
        "title": "Uzaktan bak",
        "paras": [
          "“{dist}” bölümünü aç ve bir mesafe seç, örneğin 2 metre.",
          "Ayrıntılar birbirine mi karışıyor? Sadeleştir ya da resmi büyüt.",
          "“{contrast}” aynı yerleri tonlarla gösterir: komşu şekiller farklı olmalı."
        ]
      },
      "de": {
        "title": "Aus der Entfernung ansehen",
        "paras": [
          "Öffne „{dist}“ und wähle einen Abstand, zum Beispiel 2 Meter.",
          "Verschmelzen Details? Vereinfache sie oder mach das Motiv größer.",
          "„{contrast}“ zeigt dieselben Stellen in Tönen: Benachbarte Formen sollten sich unterscheiden."
        ]
      },
      "pt": {
        "title": "Ver à distância",
        "paras": [
          "Abra “{dist}” e escolha uma distância, por exemplo 2 metros.",
          "Detalhes se misturando? Simplifique ou aumente a arte.",
          "“{contrast}” mostra os mesmos pontos em tons: formas vizinhas devem se diferenciar."
        ]
      },
      "ko": {
        "title": "멀리서 보기",
        "paras": [
          "“{dist}”를 열고 거리를 고르세요(예: 2 m).",
          "디테일이 뭉치나요? 단순화하거나 도안을 키우세요.",
          "“{contrast}”는 같은 곳을 톤으로 보여 줍니다. 이웃한 형태는 구별돼야 합니다."
        ]
      },
      "ja": {
        "title": "離れて見る",
        "paras": [
          "「{dist}」を開き、距離を選びます（例：2 m）。",
          "細部がつぶれますか？単純化するか、図柄を大きくします。",
          "「{contrast}」は同じ場所を階調で表示します。隣り合う形は区別できる必要があります。"
        ]
      },
      "fr": {
        "title": "Vu de loin",
        "paras": [
          "Ouvre « {dist} » et choisis une distance, par exemple 2 mètres.",
          "Les détails se confondent ? Simplifie-les ou agrandis le visuel.",
          "« {contrast} » montre les mêmes endroits en tons : les formes voisines doivent se distinguer."
        ]
      },
      "it": {
        "title": "Visto da lontano",
        "paras": [
          "Apri “{dist}” e scegli una distanza, per esempio 2 metri.",
          "I dettagli si impastano? Semplificali o ingrandisci il disegno.",
          "“{contrast}” mostra gli stessi punti in toni: le forme vicine devono distinguersi."
        ]
      }
    }
  ],
  "print": [
    {
      "ru": {
        "title": "Напечатать в настоящий размер",
        "paras": [
          "Открой «{printmode}» и впиши ширину рисунка в сантиметрах. Листы A4 / US Legal разложатся сами.",
          "Нажми «{makepdf}» и отправь файл на принтер.",
          "В окне принтера поставь 100 % и выключи «По размеру страницы».",
          "Измерь линейку на первой странице. Должно быть ровно 100 мм. Если нет, меняй масштаб в принтере."
        ]
      },
      "en": {
        "title": "Print at real size",
        "paras": [
          "Open “{printmode}” and enter the artwork width in centimetres. The A4 / US Legal sheets lay themselves out.",
          "Tap “{makepdf}” and send the file to the printer.",
          "In the printer window choose 100% and turn off “Fit to page”.",
          "Measure the ruler on the first page. It must be exactly 100 mm. If not, change the scale in the printer settings."
        ]
      },
      "es": {
        "title": "Imprimir a tamaño real",
        "paras": [
          "Abre «{printmode}» y escribe el ancho del dibujo en centímetros. Las hojas A4 / US Legal se reparten solas.",
          "Toca «{makepdf}» y envía el archivo a la impresora.",
          "En la ventana de impresión elige 100 % y desactiva «Ajustar a la página».",
          "Mide la regla de la primera página. Debe medir 100 mm exactos. Si no, cambia la escala en la impresora."
        ]
      },
      "tr": {
        "title": "Gerçek boyutta yazdır",
        "paras": [
          "“{printmode}” bölümünü aç ve resim genişliğini santimetre olarak gir. A4 / US Legal sayfalar kendiliğinden yerleşir.",
          "“{makepdf}” düğmesine dokun ve dosyayı yazıcıya gönder.",
          "Yazıcı penceresinde %100 seç ve “Sayfaya sığdır”ı kapat.",
          "İlk sayfadaki cetveli ölç. Tam 100 mm olmalı. Değilse yazıcı ayarlarında ölçeği değiştir."
        ]
      },
      "de": {
        "title": "In echter Größe drucken",
        "paras": [
          "Öffne „{printmode}“ und gib die Motivbreite in Zentimetern ein. Die Blätter (A4 / US Legal) ordnen sich selbst an.",
          "Tippe auf „{makepdf}“ und schick die Datei an den Drucker.",
          "Wähle im Druckfenster 100 % und schalte „An Seite anpassen“ aus.",
          "Miss das Lineal auf der ersten Seite. Es muss genau 100 mm lang sein. Wenn nicht, ändere den Maßstab in den Druckereinstellungen."
        ]
      },
      "pt": {
        "title": "Imprima no tamanho real",
        "paras": [
          "Abra “{printmode}” e informe a largura da arte em centímetros. As folhas A4 / US Legal se organizam sozinhas.",
          "Toque em “{makepdf}” e envie o arquivo para a impressora.",
          "Na janela da impressora escolha 100% e desligue “Ajustar à página”.",
          "Meça a régua na primeira página. Deve ter exatamente 100 mm. Se não, mude a escala nos ajustes da impressora."
        ]
      },
      "ko": {
        "title": "실제 크기로 인쇄",
        "paras": [
          "“{printmode}”를 열고 그림 너비를 cm로 입력하세요. A4 / US Legal 용지가 자동으로 배치됩니다.",
          "“{makepdf}”를 탭하고 파일을 프린터로 보내세요.",
          "인쇄 창에서 100%를 고르고 “용지에 맞춤”을 끄세요.",
          "첫 장의 자를 재세요. 정확히 100 mm여야 합니다. 아니면 프린터 설정에서 배율을 바꾸세요."
        ]
      },
      "ja": {
        "title": "原寸で印刷",
        "paras": [
          "「{printmode}」を開き、画像の幅をcmで入力します。A4 / US Legal用紙は自動で並びます。",
          "「{makepdf}」をタップし、ファイルをプリンターに送ります。",
          "印刷画面で100%を選び、「用紙に合わせる」をオフにします。",
          "1枚目の定規を測ります。ちょうど100 mmのはずです。違う場合はプリンター設定の倍率を変えます。"
        ]
      },
      "fr": {
        "title": "Imprimer en taille réelle",
        "paras": [
          "Ouvre « {printmode} » et saisis la largeur du visuel en centimètres. Les feuilles A4 / US Legal se placent seules.",
          "Touche « {makepdf} » et envoie le fichier à l’imprimante.",
          "Dans la fenêtre d’impression choisis 100 % et désactive « Ajuster à la page ».",
          "Mesure la règle sur la première page. Elle doit faire exactement 100 mm. Sinon, change l’échelle dans les réglages de l’imprimante."
        ]
      },
      "it": {
        "title": "Stampa a grandezza reale",
        "paras": [
          "Apri “{printmode}” e inserisci la larghezza in centimetri. I fogli A4 / US Legal si dispongono da soli.",
          "Tocca “{makepdf}” e manda il file alla stampante.",
          "Nella finestra di stampa scegli 100% e disattiva “Adatta alla pagina”.",
          "Misura il righello sulla prima pagina. Deve essere esattamente 100 mm. Altrimenti cambia la scala nelle impostazioni della stampante."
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
      },
      "tr": {
        "title": "Sayfaları birleştir",
        "paras": [
          "“{overlap}” resmin kenarını sonraki sayfada tekrarlar. 10 mm ile başla.",
          "Sayfaları artılar üst üste gelecek şekilde yerleştir: resmin aynı noktasını gösterirler.",
          "İlk sayfadaki harita sayfaların sırasını gösterir."
        ]
      },
      "de": {
        "title": "Blätter zusammenfügen",
        "paras": [
          "„{overlap}“ wiederholt den Motivrand auf dem nächsten Blatt. Beginne mit 10 mm.",
          "Lege die Blätter so, dass die Kreuze übereinander liegen: Sie markieren denselben Punkt des Motivs.",
          "Die Übersicht auf der ersten Seite zeigt die Reihenfolge der Blätter."
        ]
      },
      "pt": {
        "title": "Una as folhas",
        "paras": [
          "“{overlap}” repete a borda da arte na folha seguinte. Comece com 10 mm.",
          "Posicione as folhas para as cruzes coincidirem: elas marcam o mesmo ponto da arte.",
          "O mapa na primeira página mostra a ordem das folhas."
        ]
      },
      "ko": {
        "title": "용지 이어 붙이기",
        "paras": [
          "“{overlap}”는 그림 가장자리를 다음 장에도 인쇄합니다. 10 mm로 시작하세요.",
          "십자 표시가 겹치도록 놓으세요. 같은 지점입니다.",
          "첫 장의 지도가 용지 순서를 보여 줍니다."
        ]
      },
      "ja": {
        "title": "用紙をつなぐ",
        "paras": [
          "「{overlap}」は画像の端を次の用紙にも印刷します。まず10 mmで。",
          "十字が重なるように並べます。同じ点を示しています。",
          "1枚目の図が用紙の順番を示します。"
        ]
      },
      "fr": {
        "title": "Assembler les feuilles",
        "paras": [
          "« {overlap} » répète le bord du visuel sur la feuille suivante. Commence par 10 mm.",
          "Pose les feuilles pour que les croix coïncident : elles marquent le même point.",
          "Le plan sur la première page montre l’ordre des feuilles."
        ]
      },
      "it": {
        "title": "Unisci i fogli",
        "paras": [
          "“{overlap}” ripete il bordo dell’immagine sul foglio successivo. Parti da 10 mm.",
          "Disponi i fogli in modo che le croci combacino: segnano lo stesso punto.",
          "La mappa sulla prima pagina mostra l’ordine dei fogli."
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
      },
      "tr": {
        "title": "Sayfayı taşı ya da bir bölümü yazdır",
        "paras": [
          "Sayfayı resmin üzerinde sürükle. Oklar 1 mm taşır.",
          "Sayfa ne resmi ne de boyutunu değiştirir. Bir şeyi kesmek için düzenleyiciyi kullan.",
          "Yalnızca bir bölüm mü lazım? “{one}” seç ve sayfayı yerine koy."
        ]
      },
      "de": {
        "title": "Blatt verschieben oder Teil drucken",
        "paras": [
          "Zieh das Blatt über das Motiv. Die Pfeile verschieben es um 1 mm.",
          "Ein Blatt ändert weder Motiv noch Größe. Zum Abschneiden nimm den Editor.",
          "Nur ein Teil nötig? Wähle „{one}“ und setze das Blatt an die Stelle."
        ]
      },
      "pt": {
        "title": "Mova uma folha ou imprima um trecho",
        "paras": [
          "Arraste a folha sobre a arte. As setas movem 1 mm.",
          "A folha não muda a arte nem o tamanho. Para cortar algo, use o editor.",
          "Só precisa de um trecho? Escolha “{one}” e posicione a folha."
        ]
      },
      "ko": {
        "title": "용지를 옮기거나 일부만 인쇄",
        "paras": [
          "그림 위에서 용지를 끄세요. 화살표는 1 mm씩 옮깁니다.",
          "용지는 그림이나 크기를 바꾸지 않습니다. 잘라내려면 편집기를 쓰세요.",
          "일부만 필요하면 “{one}”을 고르고 용지를 놓으세요."
        ]
      },
      "ja": {
        "title": "用紙を動かすか一部だけ印刷",
        "paras": [
          "用紙を画像の上でドラッグします。矢印は1 mm動かします。",
          "用紙を動かしても画像とサイズは変わりません。切り落とすにはエディターを使います。",
          "一部だけ必要なら「{one}」を選び、用紙を置きます。"
        ]
      },
      "fr": {
        "title": "Déplacer une feuille ou imprimer une partie",
        "paras": [
          "Fais glisser la feuille sur le visuel. Les flèches la déplacent de 1 mm.",
          "Une feuille ne change ni le visuel ni sa taille. Pour couper quelque chose, utilise l’éditeur.",
          "Besoin d’une seule partie ? Choisis « {one} » et place la feuille."
        ]
      },
      "it": {
        "title": "Sposta un foglio o stampa una parte",
        "paras": [
          "Trascina il foglio sull’immagine. Le frecce lo spostano di 1 mm.",
          "Il foglio non cambia né l’immagine né la sua misura. Per tagliare qualcosa usa l’editor.",
          "Ti serve solo una parte? Scegli “{one}” e posiziona il foglio."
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
      },
      "tr": {
        "title": "PDF mi PNG mi",
        "paras": [
          "Ölçülü baskı için PDF kullan: santimetreler dosyada saklanır.",
          "PNG Procreate ve mesajlar için uygundur: “⤓ PNG” düğmesi ekrandakini kaydeder.",
          "Ton etiketleri varsayılan olarak yazdırılmaz. “{values}” görünümünü aç, “{printmode}” bölümüne geç ve “{plab}” altında “{pon}” ya da “{pmap}” seç."
        ]
      },
      "de": {
        "title": "PDF oder PNG wählen",
        "paras": [
          "Für maßgenauen Druck PDF verwenden: Die Zentimeter stehen in der Datei.",
          "PNG passt für Procreate und Nachrichten: Der Knopf „⤓ PNG“ speichert, was auf dem Bildschirm ist.",
          "Tonmarkierungen werden standardmäßig nicht gedruckt. Öffne die Ansicht „{values}“, gehe zu „{printmode}“ und wähle unter „{plab}“ „{pon}“ oder „{pmap}“."
        ]
      },
      "pt": {
        "title": "Escolha PDF ou PNG",
        "paras": [
          "Use PDF para imprimir no tamanho: os centímetros ficam gravados no arquivo.",
          "PNG serve para o Procreate e mensagens: o botão “⤓ PNG” salva o que está na tela.",
          "As etiquetas de tom não são impressas por padrão. Abra a visão “{values}”, vá em “{printmode}” e em “{plab}” escolha “{pon}” ou “{pmap}”."
        ]
      },
      "ko": {
        "title": "PDF와 PNG 선택",
        "paras": [
          "크기대로 인쇄하려면 PDF를 쓰세요. 센티미터가 파일에 저장됩니다.",
          "PNG는 Procreate와 메시지용입니다. “⤓ PNG”는 화면의 내용을 저장합니다.",
          "톤 태그는 기본으로 인쇄하지 않습니다. “{values}” 보기를 열고 “{printmode}”의 “{plab}”에서 “{pon}” 또는 “{pmap}”을 고르세요."
        ]
      },
      "ja": {
        "title": "PDFかPNGを選ぶ",
        "paras": [
          "サイズ通りの印刷はPDF。cmがファイルに記録されます。",
          "PNGはProcreateやメッセージ向き。「⤓ PNG」は画面の内容を保存します。",
          "階調タグは初期状態では印刷しません。「{values}」を開き、「{printmode}」の「{plab}」で「{pon}」か「{pmap}」を選びます。"
        ]
      },
      "fr": {
        "title": "PDF ou PNG",
        "paras": [
          "Utilise le PDF pour imprimer à la taille voulue : les centimètres sont inscrits dans le fichier.",
          "Le PNG convient à Procreate et aux messages : le bouton « ⤓ PNG » enregistre ce qui est à l’écran.",
          "Les étiquettes de tons ne sont pas imprimées par défaut. Ouvre la vue « {values} », va dans « {printmode} » et sous « {plab} » choisis « {pon} » ou « {pmap} »."
        ]
      },
      "it": {
        "title": "Scegli PDF o PNG",
        "paras": [
          "Usa il PDF per stampare a misura: i centimetri sono scritti nel file.",
          "Il PNG va bene per Procreate e i messaggi: il pulsante “⤓ PNG” salva ciò che vedi.",
          "Le etichette dei toni non si stampano in automatico. Apri la vista “{values}”, vai in “{printmode}” e in “{plab}” scegli “{pon}” o “{pmap}”."
        ]
      }
    }
  ]
};
