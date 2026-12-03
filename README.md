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
- Schizzo sul piano di stampa o su una faccia piana: rette e curve di Bézier, punti e maniglie modificabili, coordinate o lunghezza/angolo, forme (rettangolo, cerchio, poligono, asola), estrusione fuori/dentro/simmetrica come corpo, foro o parte del pezzo; «Modifica schizzo» lo riapre
- Selezione: clic = corpo, Ctrl+clic = faccia, spigoli evidenziati al passaggio del mouse
- Push/pull delle facce con la freccia, raccordi e smussi sui singoli spigoli (anche con la rotellina)
- Fori (corpi che sottraggono materiale), corpi separati che si uniscono solo con «Aggiungi al pezzo»
- Sposta su (appoggia una faccia su un'altra), Porta sul piano, Dividi, Correggi imperfezioni
- Anteprima di stampa con parti colorate e sbalzi oltre 45° in rosso
- Export STL (in .zip, una per parte), salvataggio/apertura progetto .json, import STL
- Comandi AI in linguaggio naturale (solo dentro claude.ai, vedi sotto)

## Limiti noti

- L'AI usa `window.claude.use("sample")`, disponibile solo quando la pagina gira come artifact su claude.ai.
  In locale la barra AI si disattiva: per riattivarla va collegata un'API (es. Anthropic Messages API tramite un piccolo backend).
- Raccordi sui bordi superiori/inferiori dei profili: dove si incontrano tre raccordi l'angolo è approssimato.
