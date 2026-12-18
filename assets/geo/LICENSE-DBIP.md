# DB-IP Country Lite

IP Geolocation by DB-IP — https://db-ip.com/

Source: IP to Country Lite, December 2026, CSV
https://db-ip.com/db/download/ip-to-country-lite
https://download.db-ip.com/free/dbip-country-lite-2026-12.csv.gz

DB-IP Lite data is licensed under the Creative Commons Attribution 4.0
International license: https://creativecommons.org/licenses/by/4.0/

Changes: transformed the public CSV ranges into a compact binary boundary table,
then compressed with gzip. Country values were not edited. The browser filters
private, reserved, unknown and unsupported country values before display.
The derived data is distributed under CC BY 4.0 with attribution.
The data is an estimate of country associated with a recorded IP, not an
observed or precise physical location.

Publisher uncompressed CSV SHA-1: 54e57bdfda449e0be2dc91c3331e1a6aa6f5d7ac
Publisher uncompressed CSV MD5: 5e117aaaf41be5df502c02ca224088d0
Independently calculated uncompressed CSV SHA-256: e6737dffa9fa0b5586ae25ccfebfd8fcc3d81bcc85e842735d414495a1c50fa0
Derived gzip SHA-256: 9734d3eda1cdede3e778da7e89df38bf9308926dbb03650de55e070441def942
Derived raw SHA-256: cd07ea87c9c43112ffaf9fe730c66902ce1444d9049f520e2b6d641302983db0

## DB-IP City Lite — Southeast Asia pilot (December 2026)

IP Geolocation by DB-IP — https://db-ip.com/

Source: https://db-ip.com/db/download/ip-to-city-lite
CSV: https://download.db-ip.com/free/dbip-city-lite-2026-12.csv.gz
License: Creative Commons Attribution 4.0 International
(https://creativecommons.org/licenses/by/4.0/).

Changes: selected 11 countries (BN ID KH LA MY MM PH SG TH TL VN),
retained original country/state/city names, omitted coordinates and all
outside-scope records, merged adjacent intervals with identical location
values, converted to a sparse explicit-range table, and gzip-compressed.
Derived data is distributed under CC BY 4.0 with attribution.
No location beyond state/province and city is displayed. Country and
city are estimates from recorded session IP, not a live physical location.

Publisher uncompressed CSV MD5: 2bfb788865910b9b14f1e9e3cbcd164f
Publisher uncompressed CSV SHA-1: 34c215775b442c5e292d0fcf30444ba6aa3b9046
Independent uncompressed CSV SHA-256: 905cb824a50390d88452a491027597fb48e070a7049a69927196f15a6b0dcf21
Derived file: dbip-sea-cities-2026-12.bin
Derived gzip SHA-256: d559996f4710665380e3d5f11a0293cc822fcc62d47839f882d4fd2e871eb9f7
Derived raw SHA-256: 3c3c50a3c9163a5deabf2a4a5c28754accfa9af5360d981d0cdff96756aeb6ef
