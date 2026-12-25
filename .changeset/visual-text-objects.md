---
"@0xkahi/pi-vim-keys": patch
---

Add bracket and quote text objects to visual mode in the main editor and both mini controls. `vib` and `vab` select inside or around the nearest `( )`, `[ ]` or `{ }`; `viq` and `vaq` do the same for `" "`, `' '` and `` ` ` ``. If the cursor is outside a pair, the next one opening on the line is used.
