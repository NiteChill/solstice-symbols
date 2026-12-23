// The types of solstice-symbol.js: the <solstice-symbol> element. Names and options come from
// svg.d.ts (generated). For JSX, see react.d.ts.
import type { SymbolName, SymbolRendering, SymbolScale } from "./svg.js"

export type { SymbolBaseName, SymbolColor, SymbolData, SymbolName, SymbolRendering, SymbolScale, SymbolSvgOptions } from "./svg.js"
export { FORMAT, SYMBOLS, symbolNames, symbolSvg } from "./svg.js"

export type SymbolActivity = "pulse" | "breathe" | "rotate" | "variable" | "draw"
export type SymbolReplaceStyle = "downUp" | "upUp" | "offUp"

/** The element's attributes (as in HTML: booleans are present or absent, square="false" turns the slot off). */
export interface SolsticeSymbolAttributes {
    /** A symbol, with its state if wanted: "bell", "bell.fill", "bell.slash". */
    name?: SymbolName
    /** In px; the text's font-size by default. */
    size?: number | string
    scale?: SymbolScale
    color?: string
    /** multicolor: the symbol's own colours, each a CSS variable to retint (--solstice-yellow). */
    rendering?: SymbolRendering
    /** Comma-separated, one colour per layer. */
    palette?: string
    filled?: boolean
    slashed?: boolean
    value?: number | string
    activity?: SymbolActivity
    emphasized?: boolean
    "replace-style"?: SymbolReplaceStyle
    "cap-height"?: number | string
    square?: boolean | "false" | "true"
}

export declare class SolsticeSymbol extends HTMLElement {
    name: SymbolName | ""
    /** -1 when unset: every level lit. */
    value: number
    filled: boolean
    slashed: boolean
    activity: SymbolActivity | ""
    emphasized: boolean
    bounce(): void
    wiggle(): void
}

declare global {
    interface HTMLElementTagNameMap {
        "solstice-symbol": SolsticeSymbol
    }
}
