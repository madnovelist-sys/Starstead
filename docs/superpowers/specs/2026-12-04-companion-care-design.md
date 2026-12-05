# Companion care

The first creature release deepens the existing sailback loop. Bonded companions have fullness and rest meters that follow active household play time and survive reloads. Existing companions start with 80% fullness and full rest. Care changes mood and gives players something to do together without putting a companion's bond or safety at risk.

At close range, the owner can feed a companion one amberfruit. Existing successful food offers and treats also fill the meter. A stocked feeder serves hungry companions who reach it. The server checks the feeder's scene, distance, stock, and the companion's hunger before using fruit.

An owner can settle their sailback for a 20-second nap when both are near a finished shelter. It recovers rest during the nap and resumes its previous behavior afterward. A command, travel with a following companion, or removal of the shelter ends the nap and preserves rest already recovered. Wild creatures keep their existing behavior.

Keeping all needs in the browser would reuse the current animation state but lose care when the scene host changes. A separate habitat building system would duplicate the feeder and shelter. Reuse those structures and the server's active clock, and let the browser animate the resulting behavior.
