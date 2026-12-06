# Forma3D

CAD 3D per creare oggetti da stampare in 3D, ispirato a Shapr3D, con modifica del pezzo tramite AI.
Funziona interamente nel browser (Three.js da CDN, nessuna installazione).

## Avvio

I moduli ES non funzionano aprendo il file con doppio clic (`file://`): serve un piccolo server locale.

```bash
npm start            # equivale a: npx serve -l 5173 .
# oppure
python -m http.server 5173
```

Poi apri http://localhost:5173

`forma3d-standalone.html` è la stessa app in un unico file (la versione pubblicata su claude.ai).

## Funzioni

- Primitive: parallelepipedo, cilindro, tubo, sfera, cono, prisma, cuneo, toro
- Schizzo su una faccia piana, sul piano di stampa o su un piano base (XY, XZ, YZ), scelti per primi con un clic (la vista si avvicina, le forme proposte stanno dentro la faccia; il solido nasce solo con «Crea solido 3D»): rette, curve di Bézier e spline (curva morbida che passa per i punti, maniglie automatiche; doppio clic su un punto = curvo ↔ spigolo, su un lato = dritto ↔ curvo; lati curvi da piegare trascinandoli; lati con Curva/Raddrizza/Inverti/Dividi; contorni che si incrociano divisi nelle loro parti (incroci in rosso); raccordo e smusso degli angoli; contorno da specchiare, ruotare, centrare, duplicare), punti e maniglie modificabili, coordinate o lunghezza/angolo, forme da trascinare o con misure (rettangolo anche arrotondato, cerchio, ellisse, poligono/esagono, triangolo, stella, asola), più contorni per schizzo (quelli interni diventano fori), estrusione fuori/dentro/simmetrica come corpo, foro o parte del pezzo; «Modifica schizzo» lo riapre
- Selezione: clic = corpo, Ctrl+clic = faccia, spigoli evidenziati al passaggio del mouse
- Selezione multipla: Alt+clic aggiunge o toglie un oggetto, Alt+trascina (o lo strumento Riquadro) seleziona gli oggetti che il riquadro tocca, Ctrl+A tutto; gli oggetti scelti si spostano, colorano, duplicano, eliminano o uniscono insieme
- Allinea (sinistra/centro/destra in X, Y, Z) rispetto alla selezione o all'ultimo oggetto scelto, Distribuisci con spazio uguale
- Ridimensiona: gizmo a cubetti o misure X/Y/Z in mm o in %, con proporzioni bloccabili (la base resta appoggiata)
- Il pezzo si vede già finito (fori, tagli, intersezioni applicati); il pulsante «Struttura» (Maiusc+S) mostra i corpi originali con fori e tagli in trasparenza. Anteprima di stampa con gli sbalzi nel menu (tasto P)
- Più facce insieme: Ctrl+clic aggiunge o toglie facce (anche di oggetti diversi), poi spostale tutte insieme o raccordane i bordi; con più oggetti selezionati, Ctrl+clic su una faccia (o «Facce sopra/sotto») sceglie la stessa faccia su tutti per estruderli insieme
- Nascondi oggetto (Maiusc+H) e Mostra tutti (Maiusc+Alt+H); occhio accanto a ogni oggetto nell'elenco del progetto
- Trasparenza (raggi X, Maiusc+X): vedi gli oggetti nascosti dentro altri; clicca di nuovo nello stesso punto per scegliere l'oggetto o la faccia che sta sotto
- Booleane dalla barra a sinistra: Unisci, Interseca, Taglia (con scelta dell'oggetto principale; il risultato resta modificabile)
- Modifica pareti: profilo laterale disegnato a mano (punti, curve di Bézier, forme pronte onda/zig-zag/botte/clessidra/svasata) applicabile a ogni oggetto
- Separa: un pezzo composto torna in corpi indipendenti, un STL con più parti staccate diventa un corpo per parte
- Tema scuro all'avvio; faccia selezionata evidenziata in giallo
- Deforma faccia: cambia le misure (e la posizione) solo della faccia scelta, l'opposta resta uguale (cilindro → tronco di cono, parallelepipedo → tronco di piramide)
- Push/pull delle facce con la freccia, raccordi e smussi sui singoli spigoli (anche con la rotellina)
- Fori (corpi che sottraggono materiale), corpi separati che si uniscono solo con «Aggiungi al pezzo»
- Sposta su (appoggia una faccia su un'altra), Porta sul piano, Dividi (piano di taglio da trascinare col mouse o spostare con le frecce), Correggi imperfezioni
- Anteprima di stampa con parti colorate e sbalzi oltre 45° in rosso
- Foto di riferimento (velina) sotto lo schizzo, con larghezza, posizione, rotazione, trasparenza e calibrazione della scala con 2 punti; ricalco automatico del contorno (tocca la forma, o «Forma principale»), con tolleranza colore e dettaglio regolabili
- Serie lineare e circolare (numero di copie, distanza dal centro, pezzo che resta al centro con le copie attorno)
- Spostamento con le frecce della tastiera di un passo in mm a scelta; tasti rapidi personalizzabili con preset (predefinito, mano sinistra, tastierino numerico)
- Scrivania: ogni progetto si salva da solo nel browser (IndexedDB, con miniatura, STL importati e foto); da lì si aprono, rinominano, duplicano ed eliminano
- Export STL (in .zip, una per parte), esportazione/importazione progetto .json (backup), import STL
- Comandi AI in linguaggio naturale (solo dentro claude.ai, vedi sotto)

## Limiti noti

- L'AI usa `window.claude.use("sample")`, disponibile solo quando la pagina gira come artifact su claude.ai.
  In locale la barra AI si disattiva: per riattivarla va collegata un'API (es. Anthropic Messages API tramite un piccolo backend).
- La scrivania vive nel browser in uso: per passare i progetti a un altro dispositivo esportali in .json.
- Raccordi sui bordi superiori/inferiori dei profili: dove si incontrano tre raccordi l'angolo è approssimato.
