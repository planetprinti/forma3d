# Forma3D – note per Claude Code

Rispondi e scrivi i testi dell'interfaccia in **italiano**. L'utente usa l'app soprattutto su PC con mouse, a volte su tablet/telefono.

## Struttura

- `index.html` – markup, CSS (blocchi `<style>` per sezione), import map dei moduli CDN, carica `src/app.js`.
- `src/app.js` – tutta la logica (un unico modulo ES).
- `forma3d-standalone.html` – build a file unico (HTML + JS inline) per pubblicarla come artifact su claude.ai.
  Per rigenerarla: sostituisci `<script type="module" src="./src/app.js"></script>` con il contenuto di `src/app.js` dentro `<script type="module">`.

Dipendenze da CDN (import map in `index.html`): three@0.160.0 (+ addons), three-mesh-bvh@0.7.3, three-bvh-csg@0.0.16, manifold-3d@3.5.5 (WASM, booleane robuste).

## Modello dati (stato `S.nodes`)

Ogni corpo: `{ id, name, type, p:{parametri}, pos:[x,y,z] (centro), rot:[gradi XYZ], hole, color, g?, mods?, pts?, cut?, mid? }`

- Unità mm, **Z in alto**, piatto di stampa z = 0.
- `type`: box, cylinder, tube, sphere, cone, prism, wedge, torus, extrude (`pts` = poligono antiorario relativo a pos), mesh (STL importato, geometria in `meshStore[mid]`, salvata solo nel record della scrivania in IndexedDB, non in localStorage).
- `hole: true` = sottrae materiale. Senza `g` toglie da ogni parte che attraversa, con `g` solo dal proprio pezzo.
- `g` = id pezzo: corpi con lo stesso `g` sono uniti e si muovono insieme. **I corpi devono restare separati salvo richiesta esplicita** (Aggiungi al pezzo).
- `cut: true` = taglio nascosto creato da Dividi.
- `isx: "<chiave>"` (solido in un pezzo) = corpo di intersezione: il pezzo è (unione dei corpi normali) ∩ (unione dei corpi con la stessa chiave) ∩ … − fori. Disegnato in viola trasparente. `partGeo(mem, hs, ev)` calcola un pezzo (Manifold `mfBool(adds, subs, ints)`, ripiego three-bvh-csg).
- `wall = { H, pts:[{p:[d, y], i?, o?, a?}] }` = pareti sagomate: profilo laterale (d = scostamento mm, y = quota 0…H, maniglie come lo schizzo). Vale per ogni tipo; il profilo si stira se l'altezza cambia.
- `tap` (box, prism, extrude, tube) = deformazione a tronco: `{ t:[sx,sy,dx,dy], b:[sx,sy,dx,dy] }` scala e sposta il tappo superiore/inferiore rispetto al profilo, lineare in mezzo. Applicata da `tapGeo` dopo la costruzione (anche dopo le booleane dei raccordi), a spigoli (`edgeLines`) e facce (`tapFace`); `faceFromHit` usa `tapInv`. È nella chiave di `geoOf`/`shapeKey`.
- `mods` = raccordi/smussi per spigolo: `{ "<id>": { k: "f"|"c", r } }`.
  Profili (box, prism, extrude, wedge): `v<i>` spigolo lungo l'estrusione al vertice i, `t<i>`/`b<i>` segmento i→i+1 sul tappo superiore/inferiore.
  Torniti: cylinder/cone `top`/`bot`, tube `to`/`ti`/`bo`/`bi`.

## Pezzi chiave di `src/app.js`

- `describe(n)` → descrizione geometrica: `prof` (profilo 2D estruso, `map` per il cuneo) o `lathe` (profilo r,z tornito).
- `roundPoly` raccorda/smussa gli angoli 2D (spigoli verticali, bordi dei torniti); `edgeCutter` + CSG per i bordi dei tappi.
- `buildGeo` / `geoOf` (cache) → geometria, `featureEdges` (spigoli disegnati, ignora le giunzioni a T delle booleane), `edgeLines` (spigoli selezionabili).
- Facce: `faceIds`, `faceInfo`, `faceFromHit`, `worldFace`. Push/pull: `pushPull`, `offsetPoly`.
- Selezione: `onTap` (clic corpo / Ctrl faccia / spigolo), hover spigoli in `pointermove`, livelli `S.level` = edge|face|group|body|part.
- Selezione multipla: `S.msel` (id dei corpi, ≥ 2; `S.sel` = l'ultimo), `isMulti()`, `selIds()`, `selMoveSet()` (corpi scelti + i loro pezzi, ciò che si muove insieme), `setMulti(ids)`. Alt+clic in `onTap`; riquadro con Alt+trascina o strumento `area` → `marqueeSelect` (prende i corpi i cui triangoli proiettati toccano il riquadro). Pannello `renderMultiPanel`; `copySet` duplica tenendo separati i pezzi.
- Schizzo su piano/faccia: `startSketch`, `sketchTap`, `finishSketch` (piano `SK` con basi u,v,n). Stato in `SKD`: `pts` = `[{p:[x,y], i?, o?}]` (maniglie Bézier entrante/uscente), `closed`, `sel`, `hist` (annulla interno), `edit` (id del corpo in modifica), `host`. Opzioni in `skOpt` (mode line|curve, h, dir out|in|sym, op new|cut|join). Tassellazione `skPoly`, inserimento punto `skInsert` (de Casteljau), forme `skShape`. Il pannello impostazioni è nell'ispettore (`renderSketchPanel`, `sketchPanelChange/Click`).
- Più contorni per schizzo: `SKD.loops` (`[{pts, closed}]`, gli altri contorni; `SKD.pts` è quello attivo). `skNewLoop`, `skActivate`, `skAddLoop`; `skItems()` dà i contorni chiudibili con annidamento (`depth` pari = solido, dispari = foro col `g` del solido che lo contiene, `par`). `finishSketch` crea un corpo per contorno. Forme: `SHAPES`, `shapePts(kind,w,h,{r,n,sn,si,t0})` (centrate), `skPlace`, `skDragShape` (trascinamento, modalità `skOpt.mode` = rect|circle|ellipse|poly|tri|star|slot), `skShape` (misure del pannello). Trascinare il tratto di un contorno lo sposta (`skDrag.kind = 'seg'`).
- Un'estrusione nata da schizzo conserva `sk` (i punti con maniglie, in coordinate locali, piano = tappo inferiore) per «Modifica schizzo». `sk` va tolto quando `pts` cambia per altre vie (push/pull laterale, specchio, correggi); non viene inviato all'AI e viene riattaccato se l'AI lascia `pts` uguale.
- Catene (`chainsOf`): segmenti consecutivi uniti da vertici lisci (svolta < 20°) formano una sola faccia `s<primo>` e un solo spigolo `t<primo>`/`b<primo>`; i vertici lisci non hanno spigolo `v`. I raccordi dei tappi usano `sweepCutter` (un utensile spazzato lungo tutta la catena) e un'unione CSG ad albero.
- Deforma faccia: `canDeform`, `deformInfo` (misure attuali), `deformFace(n, fid, {a,b,dx,dy})` → id faccia risultante, `deformBy` (freccia, ±mm). Cilindro → cono (`r1`/`r2`); faccia laterale di un box → `boxFaceToTop` riorienta il corpo (toglie i mods). Modalità `S.deform` (scheda faccia «Sposta faccia | Deforma faccia»); la freccia deforma quando `deformOn()`.
- Spline nello schizzo: punti con `a: 1` hanno maniglie automatiche (`skAuto`, chiamata da `skPoly`); trascinare una maniglia toglie `a`. `sk` conserva `a`.
- Ricalco automatico: `autoTrace(seed)` → `refPixels` (immagine ≤ 480 px) → `traceMask` (riempimento per colore dal punto, oppure soglia di Otsu) → `largestBlob` + `fillHoles` → `mooreTrace` → `contourToSketch` (media mobile, `rdp`, spigoli dove svolta ≥ 38°). Opzioni `skOpt.tt/td/ts`; si riapplica da solo se cambi le opzioni e il contorno non è stato toccato (`SKD.traceJSON`).
- Velina: `S.ref = { img (dataURL jpeg ≤2048 px), w (larghezza mm), x, y (centro sul piano), rot, op, on }`, disegnata da `refMesh()` sul piano dello schizzo; calibrazione in `SKD.cal` (2 punti, poi «Applica»). Salvata solo sulla scrivania, non in `f3proj`.
- Serie: `arrayLinear`, `arrayCirc(n, count, R, a0, keep, rotate)` (con `keep` il pezzo resta al centro e le copie stanno a distanza R), `copyGroup` copia un pezzo intero con nuovo `g`.
- Tasti: `ACTIONS` (id, etichetta, funzione) → `ACT`; `PRESETS` + `COMMON`; mappa utente in `KEYS` (localStorage `f3keys`, `{preset, map:{azione:[tasto, alternativo]}}`), nomi tasto da `keyName(e)` (es. `Ctrl+Shift+Z`, `Numpad4`). Frecce: `nudge(dir)` sposta il pezzo di `S.step` mm (`f3step`) secondo la vista; nello schizzo `skNudge`.
- Scrivania: `Desk` (IndexedDB `forma3d`/`proj`, ripiego localStorage `f3desk` senza STL). Record `{ id, name, nodes, updated, thumb, meshes:{mid: Float32Array}, ref, sample }`. `S.pid` = progetto aperto (`f3cur`); `changed()` → `scheduleSave()` (1,2 s) → `saveNow()`; miniatura `thumbnail()` al massimo ogni 8 s. `loadRecord`, `openProject`, `newProject`, `openDesk`/`renderDesk`. All'avvio si carica subito `f3proj` (copia veloce senza STL) e poi il record della scrivania.
- Separa: `separateSel` → `separatePart` (toglie `g`, ogni foro va coi solidi che attraversa, clonato se serve) e `separateMesh`/`meshShells` (STL: parti staccate, i gusci a volume negativo restano nel contenitore). Allinea: `alignSel(ax, 0|1|2)`, `distributeSel(ax)`, unità = pezzi (`alignUnits`), riferimento ultimo scelto se `S.alignLast`.
- Tema: `applyTheme`, predefinito scuro (`f3theme2`). Faccia selezionata: `faceMat` giallo.
- Comandi: `doMate` (Sposta su), `layOnBed`, `splitPart`, `fixImperfections`/`straightenPoly`, `scaleModel`.
- Booleane e anteprima: `computeParts`, `previewMesh` (sbalzi), export `stlBinary` + `zip`.
- Vista normale = pezzo finito: `sync` chiama `resultPlan()` che, per i pezzi con fori/tagli/isx, disegna in `resGroup` la geometria calcolata (`partEntry` → `partCache`, condivisa con `computeParts`; `partHoles`, `partKey`) e lascia i loro corpi come proxy invisibili ma cliccabili (`proxyMat`, `userData.proxy`). Tutti i raycast sui corpi passano da `bodyHits()` (tiene solo le superfici vere della vista calcolata). Durante un trascinamento `liveIds`/`rawify(ids)` mostrano grezzi i pezzi coinvolti; al rilascio si ricalcola. `S.struct` (`f3struct`, pulsante `#bStruct`, Maiusc+S) = vista Struttura (corpi grezzi, fori e tagli in trasparenza). L'anteprima di stampa con gli sbalzi (`S.preview`, `#bPrev`) è nel menu, tasto P.
- AI: `PROMPT` + `selContext()` → `sample.json(...)` → `sanitize()` del modello restituito.
- Undo/redo: `commit(fn)` salva lo snapshot prima della modifica; `changed()` ridisegna tutto, salva in localStorage (`f3proj`) e programma il salvataggio sulla scrivania. Undo/redo sono per progetto (si azzerano aprendone un altro).
- Render su richiesta: il loop disegna solo se `dirty`. Chi cambia la scena fuori da `sync`/`updateGizmos`/`changed` deve chiamare `invalidate()`.
- Memoria GPU: per svuotare un gruppo di helper usa `clearGroup(g)` (libera le geometrie); materiali degli helper condivisi in `M`, sfera unitaria `DOT` + `marker()`. `gcache` è LRU (200 voci) e libera le geometrie scartate.
- Booleane robuste: `mfBool(adds, subs)` usa Manifold (`MF`, caricato in modo asincrono; `toMF` salda i vertici, `fromMF`) per unioni/fori di `computeParts` e per gli utensili dei raccordi in `buildProf`. Se Manifold manca o un ingresso non è chiuso (es. STL difettoso) restituisce null e si ripiega su three-bvh-csg (che sbaglia con facce complanari). Gli ingressi devono essere solidi chiusi e orientati: `sweepCutter` e `buildProf` (che toglie i punti allineati prima di estrudere) lo garantiscono.
- Raccordi dei tappi in `buildProf`: il raccordo si propaga attraverso gli angoli verticali raccordati (catena tangente), lati vicini con lo stesso raccordo formano un solo utensile (giunzione a 45° negli angoli vivi), sugli angoli convessi raccordati il raggio è limitato a quello dell'angolo.
- Normali: `creasedNormals(g, gradi)` (pesate per area, niente effetto piramide sulle facce piane); `featureEdges` ignora i triangoli a scaglia (< 2 µm).
- Booleane: `computeParts` tiene in `partCache` il risultato CSG di ogni parte (chiave = forma e posizione dei corpi e dei fori che la toccano), così si ricalcola solo la parte modificata.

- Ridimensiona: strumento `S.tool = 'scale'` (gizmo TransformControls in modalità scale sul `pivot`). `scaleNodes(list, f, o)` cambia le misure dei corpi (anche `scaleModel` lo usa); `scaleSet()` = pezzo o selezione, origine = centro della base (`scaleOrigin`). Durante il trascinamento `scaleLive` riparte dalle copie iniziali (`scaleOrig`) e aggiorna solo le mesh; il cubetto centrale usa la distanza a schermo (raddoppia ogni 160 px). Pannello `scaleCard()` (campi `rs0-2`, `rsP`, `rsLock`).
- Booleane (pulsante `#tBool` → menu `#boolPop`, anche nel pannello multiplo): `selPieces()` (ogni pezzo conta uno), `boolOp(kind, chiave principale)`: union = stesso `g`; cut = gli altri diventano `hole` col `g` del principale; isect = gli altri diventano `isx`. Un utensile che ha già fori/isx viene fuso in una mesh con `bakePiece`.
- Pareti sagomate: `describe` mette `D.wall` = `wallTable(n.wall)` (curva tassellata con `skPoly` + `rdp`, quota sempre crescente) e `D.wrad` (radiale per cilindro, cono, tubo, sfera, toro; altrimenti scala X/Y così che i lati estremi si spostino di d). In `buildGeo`, dopo `tapGeo`: `wallPrep` (ingombro `D.wb` prima della deformazione, quote delle fette `D.wl` = punti della curva) → `wallGeo` = `sliceZ` (taglia i triangoli sui piani z, in doppia precisione, vertici vicini portati sulla fetta: resta chiuso) + `wallV`. Anche `edgeLines` (`wallPts`), `faceInfo` e `faceFromHit` (`wallInv`). Editor nell'ispettore: `S.wallEdit`, `WED`, `renderWallPanel`, `wallCanvas`/`drawWall` (canvas 2D, aggiornamento dal vivo con `wallLive`), `wallPreset`, `wallPanelClick/Change`.
- Più facce: `S.fsel = [{id, fid}]` (≥ 2; l'ultima è anche `S.sel`/`S.face`), Ctrl+clic con una faccia già scelta aggiunge/toglie. `isMultiFace()`, `checkFsel()` (pulisce se la selezione cambia), `faceList()`. Contorni gialli extra in `faceOverlays`; freccia e «Sposta di mm» spingono tutte le facce (`drag.multi`); bordi con id `"<nodo>@<spigolo>"`. `selIds()` comprende i corpi delle facce scelte (`manyBodies()`): gizmo Sposta/Ruota, frecce e Ridimensiona agiscono su tutti. Con più oggetti (`S.msel`) Ctrl+clic su una faccia → `selectFacesOf` sceglie la faccia corrispondente su ognuno (`facesAlong`: stesso id o la più esterna con la normale nel mondo allineata); pulsanti «Facce sopra/sotto» nel pannello multiplo.
- Dividi interattivo: `splitSel` apre la modalità `S.cut = { id, ax, at (mm dal centro), gap }` col piano rosso `cutPlane` (`drawCut`, chiamato da `updateGizmos`), trascinamento `cutDrag` (asse proiettato a schermo, `cutAxisPx`), frecce `cutNudge`, clic sul pezzo in `onTap`, pannello `renderCutPanel` (`cutAt`, `cutGap`, `data-cut`), barra `#modebar` con `#mbOk`. Invio → `doCut` → `splitPart`; Esc → `endCut`.
- Nascondi: `n.hid = true` (resta nel progetto, nelle statistiche e nell'esportazione; `sync` lo salta, quindi non si vede né si seleziona; un pezzo con un corpo nascosto si mostra grezzo). `hideSel` (Maiusc+H, `#tHide`, pulsanti «Nascondi»), `showAll` (Maiusc+Alt+H), `toggleHid` (occhio `data-vis` nell'elenco del progetto). `sanitize` conserva `hid`.
- Raggi X: `S.xray` (`f3xray`, pulsante `#bXray`, Maiusc+X) rende trasparenti i solidi (`solidMat`) e mostra i corpi grezzi (niente `resultPlan`), così si raggiungono anche i corpi dentro un pezzo unito. Un nuovo clic nello stesso punto (< 6 px, < 4 s) passa al corpo/faccia successivo lungo il raggio (`lastTap`, `cyc`); con Ctrl la faccia più profonda sostituisce quella appena aggiunta.

## Verifica

Non c'è una suite di test. Dopo le modifiche: `node --check src/app.js`, poi prova in browser (`npm start`) con la console aperta.
