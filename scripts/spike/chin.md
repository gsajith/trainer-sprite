# The chin row

The chin is the last row of the face. Rows count from 0 at the top of the figure, the top of the
hair or hat, so a head is `chin + 1` rows tall.

`style/` crops to the figure, so it returns and stores this row. `chin_row` in `results.py` and its
verdicts.csv is the first row below the face, as issue #36 counts it, and counts from the top of the
cleaned canvas, where the figure starts at row `top`. So `chin_row = top + chin + 1`. Convert when a
number passes between the two.
