# season-participants/lifestyle

Persistence mapper for season participant lifestyle/profile columns.

The canonical owner is `season-participants` because these columns are stored on
season participant profile records. Matches may import this mapper
for read-model projection, but orchestration/query ownership stays in its own
domain service. The profiles import is a lower context reaching up and stays in the
[context graph baseline](../../../../README.md#9-모듈-경계); do not add another one.
