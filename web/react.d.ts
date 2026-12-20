// <solstice-symbol> in React's JSX (React 19 passes custom elements' props through as
// properties or attributes). Opt in from any .d.ts or module of the app:
//
//   import type {} from "solstice-symbols/react"
//
// then import "solstice-symbols/element" once, in the browser, to define the element.
import type { DetailedHTMLProps, HTMLAttributes } from "react"
import type { SolsticeSymbol, SolsticeSymbolAttributes } from "./solstice-symbol.js"

declare module "react" {
    namespace JSX {
        interface IntrinsicElements {
            "solstice-symbol": DetailedHTMLProps<HTMLAttributes<SolsticeSymbol>, SolsticeSymbol> & SolsticeSymbolAttributes
        }
    }
}
