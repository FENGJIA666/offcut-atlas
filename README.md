# Offcut Atlas

Plan a batch of equal-width paper strips before opening fresh stock. Enter the pieces on the work order and the offcuts already on the shelf. The cutting diagram shows which lengths share each strip and where the tails go.

## Run it

Download this repository and open `app/index.html` in a browser. No installation, account or network connection is required. For a local web server, run `python3 -m http.server 8000 --directory app` and visit `http://localhost:8000`.

## Reproduce the workshop example

Use millimetres throughout. Start with 1,000 mm fresh strips and one 452 mm offcut. Request two 600 mm pieces, two 395 mm pieces and one 450 mm piece, in that order. Set the loss per separation to 2 mm and keep cut tails of 80 mm or longer.

Both methods fulfil all 2,440 mm of demand. Cutting in order opens three new strips. The suggested layout opens two. The 450 mm piece uses the 452 mm offcut and the other four pieces form two 600 + 395 pairs. This job would issue 1,000 mm less new stock under the model. Reusable tails stay in inventory and are accounted for separately from cutting loss and short cut tails.

## How the comparison works

The input-order method stays on the current strip while the next piece fits. When it needs another strip, it checks unused shelf offcuts before opening new stock. The second method sorts requests by length and fits each into the available strip that leaves the shortest tail. An exact fit needs no separation. Otherwise a full cut allowance must fit. The planner prefers fewer new strips, then lower modeled waste when both plans open the same number. It keeps the baseline if it performs better. A heuristic can miss a feasible packing.

The model assumes straight, equal-width, interchangeable strips with integer millimetre dimensions. It does not model sheet nesting, variable widths or material defects. Savings depend on the order, the starting inventory and the cutting method. A physical trial would record actual new stock issued, cut loss and discarded tails, and follow reusable tails into subsequent jobs.

## Check the calculations

With Node.js 20 or later, run `node --test tests/planner.test.cjs` from the repository root. The tests reconstruct each strip from the assigned cuts, check the full material balance, and exercise batches that benefit from keeping the input order.

The examples are synthetic workshop orders created for this project. All lengths are model inputs. No workshop participants or measurements are represented.
