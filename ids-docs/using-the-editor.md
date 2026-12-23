The editor has three panes — the **palette** on the left, the **canvas** in the middle, the **inspector** on the right — and a single toolbar across the top. This page covers the interactions you'll use every minute.

![The IDSedit editor — palette (left), canvas (center), inspector (right)](/docs/screenshots/01-editor-overview.png)

## Adding nodes

Two ways:

- **Click** a node in the palette → it's dropped near the center of the visible canvas.
- **Drag** a node from the palette to the canvas → it lands exactly where you drop.

Drag is the one you'll want once your canvas has more than a few nodes — the click drop can land on top of existing nodes.

## Connecting nodes

Every Specification has two ports: **Applicability** on the upper edge, **Requirements** on the lower edge.

To wire a facet into a spec:

1. Click and hold the small dot on the **right side** of the facet node.
2. Drag the line to the spec's `Applicability` or `Requirements` port.
3. Release.

Restriction nodes connect the same way, but the chain is `facet → restriction → spec`.

To remove a connection, select the facet or the connection itself and click the **×** on the line.

## Where you are

The bar under the toolbar shows the open **IDS file**, the **specification** you are in and the selected facet. Click a specification or facet in it to jump there. One IDS file can hold many specifications: each blue card on the canvas is a specification of the same file, not a file of its own.

**Unsaved changes** appears when the canvas has edits that are in no exported file. Your work stays in the browser tab until you close it, and the browser asks before closing. Export the IDS or the canvas to keep it. An IDS file has no place for facets that are connected to no specification, so with those on the canvas only a canvas export saves everything.

## Selecting

- **Click a node** to select just it. Its properties appear in the inspector.
- **`⌘ / Ctrl` + click** to add or remove a node from a multi-selection. This is the multi-select modifier — not Shift, as you might expect from other tools.
- **`⌘ / Ctrl` + A** selects every node on the canvas.
- **Drag across empty canvas** to marquee-select everything inside the rectangle.

A small toolbar above the selection has **Duplicate**, **Disconnect** (removes the connections and keeps the nodes) and **Delete**.

## Duplicate, copy, paste

These all work on the current selection — including multi-selections, so you can clone a whole sub-graph in one shot. Internal edges (edges between the selected nodes) come along; edges leading out of the selection don't.

To copy a whole specification, select it and click **Duplicate with facets**. The copy has its own facets and restrictions, so editing it never changes the original. Its identifier is left empty, because an identifier stands for one specification. **Clone as Profile** is different: the new specification shares the existing facets, and editing one of them changes both.

| Shortcut | Action |
|---|---|
| `⌘ / Ctrl + D` | Duplicate selection in place (offset slightly so it's visible) |
| `⌘ / Ctrl + C` | Copy to the in-canvas clipboard |
| `⌘ / Ctrl + V` | Paste — successive pastes offset further so they don't stack |

## Validation overlay

A small status pill sits in the **top-right of the canvas**:

- 🟢 **Valid** — the IDS XML the editor produces parses cleanly against the buildingSMART schema.
- 🟠 **Warnings** — non-blocking issues like a property with no `propertySet`. The XML still exports, but a checker might flag the gap.
- 🔴 **Invalid** — there's a hard problem (e.g. no specification on the canvas). Click the pill to expand the failure list.
- ⚪ **Idle** — no spec yet, nothing to validate.
- A blue pulsing dot means validation is running (debounced ~2s after your last edit).

Validation happens entirely in the browser via `@ifc-lite/ids` — there's no round-trip to a server.

## Canvas controls

Bottom-left of the canvas:

- **+ / −** — zoom in/out (or pinch / scroll-wheel).
- **Fit view** — re-fit everything on the canvas to the viewport.
- **Lock** — toggle pan/zoom on or off.
- **Map icon** — show or hide the **minimap** (lower right). Click in the minimap to jump.

## Keyboard shortcuts

All shortcuts use `⌘` on macOS and `Ctrl` on Windows / Linux.

| Shortcut | Action |
|---|---|
| `⌘ / Ctrl + Z` | Undo |
| `⌘ / Ctrl + Shift + Z` *(or `⌘ / Ctrl + Y`)* | Redo |
| `⌘ / Ctrl + A` | Select all nodes |
| `⌘ / Ctrl` + click | Add / remove from selection |
| `⌘ / Ctrl + D` | Duplicate selection |
| `⌘ / Ctrl + C` | Copy selection |
| `⌘ / Ctrl + V` | Paste |
| `Delete` / `Backspace` | Remove the selected nodes and edges |

Edits in the inspector can be undone too. Typing in one field counts as one step until you pause.

## Bulk edit

**Bulk edit** changes a value that many facets share, for example a property set that was renamed.

1. Choose the field and its current value.
2. Enter the new value.
3. Check the list: it shows every facet with that value and the specifications it belongs to. Clear the ones that should stay as they are.
4. Click **Change**. The whole change is one undo step.

Fields with a restriction are not part of a bulk edit.

## Revisions

**Revisions** lists up to 20 earlier states. One is saved whenever you import, export or restore, and you can add one with **Save current state**. Select a revision to see which specifications come back, go away or change, then click **Restore**. You can undo a restore.

Revisions are stored in this browser only. They are not a backup: clearing the browser data deletes them.

## Combining and splitting files

- **Import → Add specifications from IDS…** adds specifications from another file to the open one. You choose which.
- **Export → Export selected specification (.ids)** saves one specification as its own file.

To move a specification to another file, export it, delete it here and export what remains. Then open the other file, add the specification there and export that file too.

## Templates

Click **Templates** in the toolbar for ready-made specifications you can drop in: fire-rating checks, structural materials, space-area requirements, and more. The template lands on a clear area of the canvas — you can then edit any of its nodes like normal.

## Schema version

The toolbar's **Schema** dropdown picks the IFC version your specification targets (`IFC2X3`, `IFC4`, `IFC4X3 ADD2`). The version influences which entities, property sets, and predefined types the editor suggests. The default (`IFC4X3 ADD2`) is the latest.
