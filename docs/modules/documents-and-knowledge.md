# Documents, Knowledge & Handoff (`docs/modules/documents-and-knowledge.md`)
> Deep specs for document import, the knowledge interop and graph layer, offline LAN board handoff, and the Pentagram interoperability contract with the sibling desktop apps.

## Import & Knowledge

### Document Import Pages
Drag in PDF, Word, PowerPoint, and spreadsheet files, pick pages and layout, then annotate each page as an independent object.
* **User Intention (Non-Negotiable):** Teachers must bring lecture slides and handouts onto the board, choose a quality tier, and move, lock, and export pages with ink that erases without touching the page itself.
* **Visual / UI Behavior:** Insert Document or drag-and-drop opens a thumbnail picker with a range box and row, grid, or stacked layout. Quality changes pixel density only, so board size stays identical. The About dialog reports whether LibreOffice or the built-in engine was used, and an environment switch forces the built-in path.
* **Verified By:** `node scripts/smoke.js --new-features`
* **Code Anchors:**
  * `src/js/insert.js :: insertDocument`
  * `src/js/insert.js :: layoutPages`
  * `src/js/importers/pdf.js :: openPdf`
  * `src/js/importers/pdf.js :: pdfToPages`
  * `src/js/importers/pdf.js :: renderPageTo`
  * `src/js/importers/pptx.js :: pptxToSlides`
  * `src/js/importers/slidemedia.js :: fixSlideMedia`
  * `src/js/ui/pagepicker.js :: choosePages`
  * `src/js/ui/pagepicker.js :: parseRange`
  * `main.js :: convertWithSoffice`
  * `main.js :: convertWithHiddenWindow`
  * `msoffice.js :: convertWithMsOffice`

### Knowledge Interop Graph
Bidirectional JSON Canvas, an interactive knowledge graph, an Obsidian Markdown sidecar with frontmatter and math, excerpt tethers, and a document table of contents.
* **User Intention (Non-Negotiable):** Notes must move between GaussBoard and Obsidian cleanly, appear as a force-directed network with zoom, search and drag, and keep LiquidText-style links back to the source region of a document.
* **Visual / UI Behavior:** A graph modal renders boards and tags as nodes with community colouring, search and clustering toggles. Sidecar export runs on demand or automatically on save, producing YAML frontmatter plus rendered math. Excerpts draw elastic tether lines with glide-to-source badges, and the document navigator offers a thumbnail and heading outline with search.
* **Verified By:** `node --test test/phase5-obsidian-and-graph.test.mjs`
* **Code Anchors:**
  * `src/js/core/json-canvas.js :: exportToJsonCanvas`
  * `src/js/core/json-canvas.js :: importFromJsonCanvas`
  * `src/js/core/markdown-sidecar.js :: generateMarkdownSidecar`
  * `src/js/core/boardrefs.js :: executeWikilinkAction`
  * `src/js/ui/graph-view.js :: GraphViewModal`
  * `src/js/ui/pdf-sidebar.js :: PdfSidebarDrawer`

## Handoff & Ecosystem

### LAN Handoff Sync
Device-to-device board handoff on the same Wi-Fi with X25519 and AES-256-GCM, one-time codes, previews, and firewall self-checks.
* **User Intention (Non-Negotiable):** Classrooms must send boards without a cloud or accounts, with remember-versus-just-now pairing, explicit accept, replace, or keep-both choices, and absolutely no automatic acceptance.
* **Visual / UI Behavior:** Sharing is off by default in Settings. The receiver shows a pairing code, and the sender previews board name, size, and thumbnail before anything is written. Firewall repair is available on Windows with an elevation prompt and is detect-only on macOS and Linux.
* **Verified By:** `node test/sync.test.js`
* **Code Anchors:**
  * `sync/protocol.js :: PROTOCOL`
  * `sync/protocol.js :: createPairingKeys`
  * `sync/protocol.js :: seal`
  * `sync/protocol.js :: open`
  * `sync/node.js :: createSyncNode`
  * `sync/node.js :: beginPairing`
  * `sync/firewall.js :: winInspect`
  * `sync/firewall.js :: repair`
  * `sync/desktop.js :: createSyncService`

### Pentagram And RAG Manager Interoperability
Connects GaussBoard to the central RAG Manager (`:27130`), Obsidian (`Zettelkasten` vault, `:27125`), Mermaid Manager, DeepTutor (`:8001`), and Anki (`:8765` / Anki Pentagram Bridge `:8766`) through canonical cross-reference sidecars, URI handling, idempotent Anki sync, and a headless CLI export.
* **Canonical Payloads & Sidecars (`gaussboard-auditor` contract alignment):**
  * RAG ingest, transcription, and search bridges standardize on `file_path` (local audio/media), `event_type` (ingest event discriminant), and `top_k` (search result cap) alongside optional `cluster` (`academic` / `cognition` / `general` / `all`) and `domain` filters, returning hit `cluster` / `domain` metadata plus `xrefId` and `sourceUri`.
  * Markdown sidecars and ingest payloads carry both `diagram_path` (primary) and `diagram_paths` (full list), `anki_note_ids`, transcripts, and canonical `Zettelkasten` vault paths (replacing legacy `Nihon` references).
  * Practice Engine bank exports target the canonical `Practice/Banks/` subfolder in Obsidian rather than bare `Practice/`.
* **Wave 2 Concept-Cluster Pipeline:** Cluster boards (`gaussboard://`) attach `cluster_slug` and `notebooklm_media_refs` pointing to `E:\Books\_notebooklm\<cluster-slug>\` (Gemini Notebook slides, mind maps, audio/video overviews) linked by `xref_id`, keeping heavy binary artifacts out of `.gaussboard` archives and synced vault folders.
* **External-URI Guard:** `src/js/core/boardrefs.js` wikilink/URI navigation and main-process external link handlers (`src/js/platform/security.cjs :: safeExternalUrl`) enforce user confirmation before opening external URIs, preventing accidental or untrusted launches.
* **User Intention (Non-Negotiable):** Editing a board, card, diagram, or lecture transcript must update cross-references across the sibling apps without duplicate Anki cards, broken deep links, copied binary bloat, or silent overwrite conflicts.
* **Visual / UI Behavior:** Sidebar actions push the current board to the ecosystem, search the RAG index, or hand a context bundle to DeepTutor (liveness checked via `/health/live`). Incoming `gaussboard://` links open the referenced object directly, and the CLI supports inspect, Markdown export, and Canvas export with JSON output before any window is created.
* **Verified By:** `node --test test/ecosystem-bridges.test.mjs`
* **Code Anchors:**
  * `src/js/core/pentagram-sync.js :: buildBoardSyncBundle`
  * `src/js/core/pentagram-sync.js :: syncBoardToEcosystem`
  * `src/js/core/anki.js :: syncBoardToAnki`
  * `src/js/core/anki.js :: exportBoardToPracticeBank`
  * `src/js/core/markdown-sidecar.js :: collectBoardSidecarMetadata`
  * `src/js/core/boardrefs.js :: executeWikilinkAction`
  * `src/js/platform/security.cjs :: safeExternalUrl`
  * `electron/rag-bridge.cjs :: postRagIngestEvent`
  * `electron/rag-bridge.cjs :: searchRagEcosystem`
  * `electron/triarchy-bridge.cjs :: syncToObsidianVault`
  * `electron/triarchy-bridge.cjs :: parseGaussBoardDeepLink`
  * `electron/cli-export.cjs :: runCli`
  * `electron/global-resources.cjs :: getEcosystemServices`
