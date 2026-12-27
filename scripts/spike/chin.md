# The chin row

The chin is the last row of the face. Rows count from 0 at the top of the figure, the top of the
hair or hat, so a head is `chin + 1` rows tall.

`style/` returns and stores this row. `chin_row` in `results.py` and its verdicts.csv is the first
row below the face, as issue #36 counts it, so `chin_row = chin + 1`. Convert when a number passes
between the two.
