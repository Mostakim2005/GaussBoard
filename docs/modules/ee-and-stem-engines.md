# EE & STEM Engines (`docs/modules/ee-and-stem-engines.md`)
> Deep specs for the electrical-engineering workbench, the dual circuit engines, the math and chemistry suites, the visualization studio, the simulation and writing tools, and the SharedLibraries download pipeline.

## Electrical Engineering

### Circuit Sim EE Workbench
Headless circuit engine with semiconductors, 555 timer, industrial presets, and live meters that drive LEDs correctly across long circuits.
* **User Intention (Non-Negotiable):** EE students must wire DOL and forward-reverse presets that actually latch, see correct diode drops and driver outputs, measure continuity with the DMM, and export a bill of materials.
* **Visual / UI Behavior:** A 2.5D workbench modal with object-textured components, animated current particles, snapped terminals, curved wires, and Web Audio clicks and hums. Presets load a complete bench; the DMM and oscilloscope read the live solution; the BOM exports as Markdown.
* **Verified By:** `node scripts/smoke.js --new-features`
* **Code Anchors:**
  * `src/js/core/circuit-sim.js :: IndustrialCircuitSim`
  * `src/js/core/circuit-sim.js :: step`
  * `src/js/core/circuit-sim.js :: addComponent`
  * `src/js/core/circuit-sim.js :: addWire`
  * `src/js/core/circuit-sim.js :: loadPresetDOL`
  * `src/js/core/circuit-sim.js :: loadPresetForwardReverse`
  * `src/js/core/circuit-sim.js :: generateBOM`
  * `src/js/ui/circuit-workbench.js :: CircuitWorkbenchModal`

### Dual Circuit Simulation With Ngspice
Dual circuit engine combining the built-in interactive solver with a switchable SPICE solver, netlist export, and a TINA launcher.
* **User Intention (Non-Negotiable):** Preserve the interactive industrial-control simulation while gaining non-linear transient and AC analysis, netlist export, and external tool interop, without growing the core PWA bundle.
* **Visual / UI Behavior:** A solver toggle switches between the instant interactive path and the SPICE path. Netlists export to file, runtime availability is reported before launch, and the external EDA launcher stays behind an explicit button.
* **Verified By:** `node --test test/wishlist-features.test.mjs`
* **Code Anchors:**
  * `src/js/core/spice-engine.js :: SpiceEngine`
  * `src/js/core/spice-engine.js :: generateSpiceNetlist`
  * `src/js/core/spice-engine.js :: exportSpiceNetlistFile`
  * `src/js/core/spice-engine.js :: setMode`
  * `electron/spice-bridge.cjs :: getSpiceRuntimeStatus`
  * `electron/spice-bridge.cjs :: resolveNgspiceWasmPath`

## Mathematics & Chemistry

### Math Studio CAS Grapher
Offline math studio with palette-driven editing, a matrix builder, a quick evaluator, and 2D/3D graphing with tangent and Riemann shading.
* **User Intention (Non-Negotiable):** Students must edit matrices and calculus symbols offline, see correct domain and asymptote handling, and export syntax without any network call.
* **Visual / UI Behavior:** The math dialog offers calculus, linear-algebra, cases, Greek, symbol, physics, and stats palettes with on-demand KaTeX rendering. The grapher handles explicit, implicit, polar, and three-dimensional surfaces with tangent tracking and Riemann shading, and the CAS delegates exact symbolic work to local Python when available with a pure-JS fallback.
* **Verified By:** `node --test test/math-and-video.test.mjs`
* **Code Anchors:**
  * `src/js/core/scientific-math.js :: SymbolicCAS`
  * `src/js/core/scientific-math.js :: naturalMathToLaTeX`
  * `src/js/ui/mathedit.js :: MathEditor`
  * `src/js/ui/function-grapher.js :: FunctionGrapherModal`
  * `electron/cas-sympy.cjs :: evalSympy`

### Chemistry Lab Suite
Offline chemistry workbench with a full periodic table, exact equation balancer, SMILES sketcher, and interactive three-dimensional molecule viewer.
* **User Intention (Non-Negotiable):** STEM students must balance reactions, inspect element properties and shell structure, sketch structures, and stamp publication-ready chemistry cards onto the canvas without internet access.
* **Visual / UI Behavior:** The periodic table modal filters and inspects 118 elements with shell diagrams and a molar-mass calculator. The balancer reports reactant and product coefficients plus reaction class; the sketcher stamps a rendered structure card or hands off to the 3D viewer; the viewer rotates, labels, and stamps a molecule card.
* **Verified By:** `node scripts/smoke.js --new-features`
* **Code Anchors:**
  * `src/js/core/chemistry.js :: balanceChemicalEquation`
  * `src/js/core/chemistry.js :: calculateMolarMass`
  * `src/js/core/chemistry.js :: insertReactionCard`
  * `src/js/ui/periodic-table.js :: PeriodicTableModal`
  * `src/js/ui/chemical-sketcher.js :: ChemicalSketcherModal`
  * `src/js/ui/molecule-viewer.js :: MoleculeViewerModal`
  * `src/js/ui/molecule-viewer.js :: loadCustomMolecule`

## Visualization, Simulation & Libraries

### Visualization Studio And Mermaid Bridge
Offline Mermaid flowchart and mindmap plus Chart.js builder with strict SVG sandboxing and round-trip delegation to an external Mermaid editor.
* **User Intention (Non-Negotiable):** Students need diagram authoring that works offline, validates before rendering, and can be handed to a full external editor without losing the board copy.
* **Visual / UI Behavior:** The studio offers a code panel, a structured flowchart and mindmap builder, dataset rows for charts, and live validation messages before the render is stamped onto the board. A round-trip button writes a temporary diagram file, watches it for external saves, and refreshes the board copy.
* **Verified By:** `node --test test/diagrams.test.mjs`
* **Code Anchors:**
  * `src/js/core/diagrams.js :: renderMermaidSvg`
  * `src/js/core/diagrams.js :: renderChartDataUrl`
  * `src/js/core/diagram-builder.js :: VisualDiagramBuilder`
  * `src/js/ui/visualization-dialog.js :: VisualizationDialog`
  * `electron/mermaid-bridge.cjs :: openInMermaidManager`

### Interactive STEM Simulations And Writing Tools
Offline Canvas physics simulations, an offline academic dictionary with speech, a LaTeX-aware technical writing linter, in-canvas Kanban boards, inline Dataview metadata, and a video lecture player with subtitles and bookmarks.
* **User Intention (Non-Negotiable):** Students must explore physics interactively, look up terminology and hear it pronounced, keep technical prose honest about citations and passive voice, plan work on a board, and review recorded lectures with searchable subtitles — all offline.
* **Visual / UI Behavior:** The simulation runner provides selectable presets with live controls and frame capture to the board. The dictionary modal and popover speak entries. The linter grades readability and lists issues before offering a fix pass. Kanban and Dataview render as board cards with interactive checkboxes. The video dialog plays local or embedded sources, overlays subtitles, searches cues, and stamps timestamp bookmarks.
* **Verified By:** `node --test test/math-and-video.test.mjs`
* **Code Anchors:**
  * `src/js/ui/phet-runner.js :: PhetRunnerModal`
  * `src/js/ui/academic-dictionary.js :: AcademicDictionaryModal`
  * `src/js/core/technical-linter.js :: TechnicalLinter`
  * `src/js/core/kanban.js :: KanbanManager`
  * `src/js/core/dataview.js :: DataviewEngine`
  * `src/js/ui/video-dialog.js :: VideoPlayerDialog`
  * `src/js/ui/subtitles.js :: SubtitleDisplay`
  * `src/js/core/fsrs.js :: repeat`

### SharedLibraries Offload And Downloader
Offloads heavy optional libraries to `%LOCALAPPDATA%\SharedLibraries` on desktop or `CacheStorage` in the browser, checks availability on startup and on demand, and offers an interactive downloader.
* **User Intention (Non-Negotiable):** Keep the core board and PWA package lean and fast without silently failing when an optional engine is invoked, and without forcing manual terminal installs.
* **Visual / UI Behavior:** On startup and when opening an optional engine, missing libraries raise a modal listing ready and missing entries, the destination path for each platform, live download progress, per-library and bulk download actions, and a do-not-ask-on-startup toggle. Downloads are restricted to an explicit HTTPS allowlist and land through atomic writes.
* **Verified By:** `node --test test/tabs-and-libraries.test.mjs`
* **Code Anchors:**
  * `src/vendor/libraries.json :: manifestVersion`
  * `electron/library-manager.cjs :: loadMergedManifest`
  * `electron/library-manager.cjs :: downloadLibraries`
  * `electron/global-resources.cjs :: resolveCommonLibrariesDir`
  * `src/js/core/lib-loader.js :: loadScriptLibrary`
  * `src/js/ui/library-inspector.js :: checkLibrariesOnStartup`
  * `src/js/ui/library-inspector.js :: promptMissingLibraries`
  * `src/js/ui/library-inspector.js :: showLibraryInspector`
