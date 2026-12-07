# Tura Zhol: Kazakhstan domain facts for the software (checked 24 Nov 2026)

Legend: **[V]** checked against the cited source. **[P]** partly checked or the sources disagree. **[U]** not checked; it is an engineering estimate.

## 1. Licence plates
- **[V]** The current format has been issued since 2012. It shows the KZ flag, then 3 digits + 3 Latin letters + a 2-digit region code in a separate box, for example `123 ABC 02`. The letters do not encode the region. Old plates stay valid while they are readable. https://tengrinews.kz/autonews/nomera-regionov-kazahstana-avtomobilnyih-nomerah-polnyiy-596775/
- **[P]** Plates for legal entities (company vehicles) use 3 digits + 2 letters + region, for example `123 AB 02`. Sources: https://licenseplatemania.com/landenpaginas/kazachstan.htm and the same split appears in fb.ru and search summaries. I found no official text from the Interior Ministry (MVD).
- **[P]** Trailers since 2012 use 2 digits + 3 letters + region (`23 ADR 02`). There is also a two-line version with the letters above the digits (`HCA / 50`, region 02). Sources are plate-collector sites only: https://olavsplates.com/kazakhstan.html
- **[P]** Yellow plates for foreign citizens and companies with foreign capital use 1 letter + 4 digits + region (`P 0055 02`). Series F, H, G, I, J, K were extended for foreign-owned motorcycles and trailers by an MVD order of 9 Jul 2026. https://www.zakon.kz/pravo/6524927-izmenilis-nekotorye-formy-gosnomerov-avto.html
- **[V]** Old format (1993–2012): region letter + 3 digits + 3 letters for individuals (`A 643 KCG`) or 2 letters for organisations (`A 644 DC`). https://en.wikipedia.org/wiki/Vehicle_registration_plates_of_Kazakhstan
- **[V]** New in 2027: electric-vehicle plates (individuals, companies, electric trucks) keep the white background but get a **green region box**, effective 1 Jan 2027. The camera/OCR must not rely on box colour. https://informburo.kz/novosti/zelenye-nomera-dlia-elektromobilei-vvodiat-v-kazaxstane-mvd-utverdilo-novyi-dizain
- **[V]** Region codes 18 Abai, 19 Jetisu and 20 Ulytau have been issued since 23 Sep 2022. Owners did not have to replace old plates (many still show 09 or 16). https://www.zakon.kz/sobytiia/6025657-avtovladeltsy-trekh-oblastei-stali-poluchat-gosnomera-s-novym-kodom.html
- **[U]** I could not confirm whether any Latin letters are excluded. Accept A–Z.

## 2. Electronic waybills and accompanying documents
- **[V]** ESUTD (esutd.gov.kz) is the unified system for transport documents (e-TTN and trip sheets). Its rules come from Order No. 258 of 25 May 2021 (Ministry of Industry and Infrastructure Development). Electronic TTN has been possible since 1 Jul 2021. https://pro1c.kz/articles/tmz/edinaya-sistema-ucheta-transportnykh-dokumentov-elektronnye-ttn-i-putevye-listy/
- **[V]** Registration became mandatory on 1 Jun 2026 for vehicles over 3.5 t. Fines are 20–80 MRP under Art. 571-1 of the Administrative Code. https://kapital.kz/business/149181/kak-biznesu-perestroit-logistiku-i-izbezhat-shtrafov.html
- **[V]** **That obligation was then frozen until 1 Jun 2027** by an order of 23 Jul 2026. Use is voluntary for now. https://kapital.kz/economic/151802/gotov-li-biznes-k-cifrovizacii-gruzoperevozok.html
  - **The app must support paper TTN now and e-TTN later.**
- **[V]** ESUTD e-TTN workflow:
  1. The shipper creates the TTN and signs with an electronic signature (ЭЦП).
  2. The carrier signs.
  3. The consignee signs; the TTN becomes active.
  4. The consignee enters arrival and departure times; the TTN becomes completed.

  Cargo lines hold: category, name, loading address, delivery address, mass in tonnes, dimensions, arrival and departure times, and a hazardous-cargo flag. https://pro1c.kz/articles/prochee/kak-oformit-ttn-v-esutd-instruktsiya-dlya-gruzootpraviteley/
- **[V]** **No public ESUTD API is documented**, although the rules say API access exists. https://astanahub.com/ru/tech_task/razrabotka-integratsii-s-esutd-dlia-avtomatizirovannogo-sozdaniia-i-soprovozhdeniia-elektronnykh-tovarno-t
- **[V]** SNT (accompanying goods waybill) in IS ESF: new rules and forms under Ministry of Finance Order No. 657 of 31 Oct 2025, effective 1 Jan 2026.
  - It is mandatory domestically only for regulated goods (fuel, alcohol, LPG, precursors) and traceable goods, and for all EAEU import/export. One SNT per vehicle, issued no later than the start of shipment.
  - The form includes carrier (fields 37–38), vehicle make and plate (90.1–90.2), driver name and IIN (90.3–90.4), contract, and goods lines with HS code, quantity and **net weight**. There is no gross weight field. https://zakon.uchet.kz/rus/docs/V2500037317
- **[P]** I found nothing saying cement is in the domestic SNT list. Treat SNT as optional, used when the goods are traceable or exported.
- **[V]** IS ESF and the Virtual Warehouse have a SOAP API with an SDK from the State Revenue Committee (KGD). 1C:Бухгалтерия для Казахстана exchanges SNT through it directly (release 3.0.37.1 and later). https://pro1c.kz/news/avtomatizatsiya/podderzhka-obmena-s-modulem-virtualnyy-sklad-informatsionnoy-sistemy-vypiski-elektronnykh-schetov-fa/
- **[V]** IIN/BIN check: 12 digits. Digit 12 = (sum of a_i × i for i = 1..11) mod 11. If the result is 10, recompute with weights 3,4,5,6,7,8,9,10,11,1,2. If it is 10 again, the number is invalid. https://gist.github.com/adilkhash/cca3e4ee73e75c2fc405af901d7672f6

## 3. Truck scales
- **[V]** OIML R76 accuracy class III, maximum permissible error at initial verification:

  | Load range | Max error |
  |---|---|
  | up to 500e | ±0.5e |
  | 500e–2000e | ±1e |
  | 2000e–10000e | ±1.5e |

  The error allowed in service is twice these values. https://legislation.gov.uk/uksi/1995/1907/schedule/2/paragraph/4/made?view=plain
- **[V]** A typical 60 t weighbridge has class III, e = 20 kg, 3000 divisions. https://all-pribors.ru/docs/36125-07.pdf
  - For e = 20 kg the in-service error is ±20 kg up to 10 t, ±40 kg for 10–40 t, and ±60 kg above 40 t.
  - Net weight = gross − tare, so the error of one net measurement is up to ±80–100 kg. Comparing two different scales (the supplier's and the plant's) therefore gives up to about 0.4–0.6% on a 25 t load in the worst case.
- **[P]** Fraud schemes:

  | Scheme | Status / source |
  |---|---|
  | Axle left off the platform; two trucks on the platform | [V] https://www.mt.com/content/dam/non-indexed/po/tandl/Guide/WP_Fraud_Prevention_Guide_RU_low-res.pdf |
  | Radio remote that shifts zero in the load-cell circuit | [V] https://habr.com/ru/articles/769028/ |
  | Tare fraud: ballast, extra fuel, a person or spare wheels at tare, removed before the gross weighing | [U] |
  | Water or snow on the load; snow and ice on the body melting between weighings | [U] |
  | Trailer swap or cloned plate between the two weighings | [U] |
  | Operator types or edits the weight by hand | [U] |
  | Cement residue left in a tanker | [U] |
- **[V]** Terminals output data over RS-232/RS-485 (ASCII stream) or Modbus RTU/TCP; for example the FW650 supports Modbus-RTU/TCP and UDP. https://www.prom.uz/ads/58vesovoi-terminal-fw650/ In 1C installations it is common to put a gateway service between the COM port and HTTP. https://infostart.ru/public/2726489/
- **[V]** Kazakhstan legal gross mass: tractor-trailer combinations 28 / 36 / 40 / 44 t for 3 / 4 / 5 / 6 axles; single 3-axle truck 25 t (26 t with conditions). https://www.nur.kz/society/2132586-kakie-avto-mogut-ezdit-po-dorogam-kazahstana-kazavtozhol-ozvuchil-dopustimye-massy/ Overload fines go up to about 3.7M KZT. https://www.caravan.kz/?p=19097831

## 4. Cement plants (context only)
- **[V]** Kazakhstan produced a record 14.4 Mt of cement in 2025. https://kapital.kz/economic/145554/proizvodstvo-cementa-v-kazahstane-dostiglo-rekordnyh-144-mln-tonn.html
- **[V]** Installed capacity is about 18 Mt/yr across 16 plants. https://forbes.kz/articles/pochemu-proizvoditeli-tsementa-protiv-novyh-zavodov-v-kazahstane-bc8bc2
- **[V]** Example plants:
  - Steppe Cement (Karaganda) planned 1.85 Mt for 2025. https://www.spglobal.com/energy/en/news-research/latest-news/fertilizers/062625-kazakhstans-steppe-cement-sees-surge-in-clinker-production-in-2025
  - Shymkentcement (Heidelberg) is 1 Mt/yr; CaspiCement (Shetpe) is 0.8 Mt/yr. https://kz.kursiv.media/2020-11-05/kto-kontroliruet-cementnyy-biznes-v-kazakhstane/amp/
- **[V]** Cement tanker semi-trailer 30 m³: own mass 4.8–6 t, payload 24–27 t. https://en.sespel.com/catalog/cementovozi/sf3u30/ and https://www.prom.uz/ads/polupritsep-tsisterna-pptst-28/
- **[V]** 25 t 6x4 dump truck: own mass 14.7 t. https://www.prom.uz/ads/samosval-25-t-dizel-6x4/
  - At 25 t it is about 15 t over the legal 25 t gross limit, so it is only usable on internal quarry roads.

## 5. Nur Zholy / Khorgos, November 2025
- **[V]** The State Revenue Committee (KGD) reported about **1,500 trucks** in the queue on 12 Nov 2025. https://cdb.kz/sistema/novosti/o_vremennom_skoplenii_gruzovykh_avtotransportnykh_sredstv_na_punkte_propuska_nur_zholy/
  - China agreed on 22 Oct to accept at least 800 trucks/day, rising to 1,000. In reality it took 700–750/day from 8 to 12 Nov.
  - **650/day is Kazakhstan's own electronic-queue (СЭО) limit, set from 13 Nov.** It is not China's acceptance rate.
- **[V]** NUR.KZ reported a queue of about **50 km**, still standing on 14 Nov and not having moved for 4 days. https://www.nur.kz/society/2309148-polnyy-bespredel-probka-na-50-km-obrazovalas-na-granice-kitaya-i-kazahstana-video/
  - "Drivers waited for days" is supported.
- **Pitch note:** the border already ran an electronic queue, but its daily limit did not match real throughput. Tura Zhol's live re-planning answers exactly that problem.

## 6. 1C
- **[V]** 1C:ERP Управление предприятием 2 для Казахстана is current (release 2.4.5.21, Jul 2026). https://pro1c.kz/update/?PRODUCT_ID=1318
- **[P]** Other common configurations: 1C:Бухгалтерия 8 для Казахстана 3.0 (the most widespread), 1C:Управление торговлей для Казахстана, 1C:Комплексная автоматизация для Казахстана, and the older 1C:УПП.
- **[V]** Integration options:
  - Standard OData v3 REST interface (platform 8.3.5 or later, published on a web server). https://its.1c.ru/db/intgr83/content/47/hdoc
  - Custom HTTP services.
  - EnterpriseData (XDTO) exchange, which suits standard configurations. https://forum.infostart.ru/forum15/topic260407/
- **Recommendation [U]:** ship a 1C *extension* (.cfe) with an HTTP service, and fall back to OData reads of the counterparty and product catalogues.

## 7. SMS and maps
- **[V]** Mobizon: 16.6 KZT/SMS on Kcell; 19.6 promotional or 11.4 transactional on Altel/Tele2; 17.8 on Beeline. Own sender name costs 14,500–20,800 KZT/month and takes up to 30 days to register. https://mobizon.kz/prices
- **[V]** SMSC.kz: about 17–21 KZT/SMS. https://smsc.kz/tariffs/
- **[U]** A GSM modem (AT commands or gammu) is enough for about 200 SMS/day. Operators may block bulk sending from an ordinary SIM.
- **[V]** 2GIS Routing API includes **truck routing in Kazakhstan** and uses live or statistical traffic. A demo key is limited to 50 km. https://docs.2gis.com/en/api/navigation/routing/overview Distance Matrix: https://docs.2gis.com/en/api/navigation/distance-matrix/start
- **[V]** Yandex Distance Matrix uses current, forecast and historical traffic and is priced in KZT. https://yandex.ru/maps-api/products/distancematrix-api

---

## Implementation constants

**Plate normalisation.** Uppercase, remove spaces and dashes, and map Cyrillic look-alikes to Latin: А→A, В→B, Е→E, К→K, М→M, Н→H, О→O, Р→P, С→C, Т→T, Х→X, У→Y. Because each position is either a digit or a letter, apply OCR fixes by position: O↔0, I↔1, B↔8, S↔5, Z↔2, G↔6.

```
REGION   = (0[1-9]|1[0-9]|20)
KZ_PERSONAL = ^(\d{3})([A-Z]{3})(0[1-9]|1[0-9]|20)$
KZ_LEGAL    = ^(\d{3})([A-Z]{2})(0[1-9]|1[0-9]|20)$
KZ_TRAILER  = ^(\d{2})([A-Z]{3})(0[1-9]|1[0-9]|20)$        # [P]
KZ_TRAILER2 = ^([A-Z]{3})(\d{2})(0[1-9]|1[0-9]|20)$        # 2-line read order → canonicalise
KZ_FOREIGN  = ^([A-Z])(\d{4})(0[1-9]|1[0-9]|20)$           # yellow [P]
KZ_OLD      = ^([A-Z])(\d{3})([A-Z]{2,3})$                 # 1993–2012
RU_FALLBACK = ^[ABEKMHOPCTYX]\d{3}[ABEKMHOPCTYX]{2}\d{2,3}$ # needs manual confirm
```

**Region codes:**

| Code | Region | Code | Region |
|---|---|---|---|
| 01 | Astana | 11 | Kyzylorda |
| 02 | Almaty (city) | 12 | Mangystau |
| 03 | Akmola | 13 | Turkistan |
| 04 | Aktobe | 14 | Pavlodar |
| 05 | Almaty region | 15 | North Kazakhstan |
| 06 | Atyrau | 16 | East Kazakhstan |
| 07 | West Kazakhstan | 17 | Shymkent |
| 08 | Zhambyl | 18 | Abai |
| 09 | Karaganda | 19 | Jetisu |
| 10 | Kostanay | 20 | Ulytau |

Old region letters (per Wikipedia, [P]): A→02, B→05, C→03, D→04, E→06, F→16, H→08, K/M→09, L→07, N→11, P→10, R→12, S→14, T→15, X→13, Z→01.

**Net-weight tolerance vs waybill** (engineering defaults, configurable, [U]). The alert threshold is the larger of the percentage and the floor in kg. Below 1× tolerance: OK. Between 1× and 2×: warning. Above 2×: alert to the dispatcher.

| Material | Tolerance | Floor | Reason |
|---|---|---|---|
| Bulk cement | 0.3% | 80 kg | |
| Bagged cement | bag count × 50 kg, ±0.5% | 100 kg | |
| Gypsum | 0.5% | | |
| Iron additive | 0.5% | | |
| Limestone | 0.5% | | |
| Coal | 1.0% | | moisture, dust |
| Slag / ash | 1.0% | | |
| Clay / loam | 1.5% | | moisture |

Seasonal setting: +0.5 percentage point for rain or snow. Never below a floor of 100 kg (two scales × in-service error).

**Extra checks:**
- Tare drifts more than 2% or 300 kg from the vehicle's rolling median.
- Gross weight above the legal limit for the axle configuration: 40 t for 5 axles, 44 t for 6.
- Trailer plate at tare weighing differs from the plate at gross weighing.
- Positioning sensors not clear, or the reading is not stable for 3 s.
- Any weight entered by hand.

**Seed numbers for a fictional 1.5 Mt/yr plant** ([U], derived from typical process ratios):
- Clinker factor 0.85, giving about 3,900 t/day of clinker over 330 days. Raw meal is about 1.55 t per t of clinker.
- Distances: limestone from the plant's own quarry 3–8 km, clay 8–15 km, gypsum 80–200 km, iron additive 150–400 km, coal 300–900 km, customers 30–350 km.
- Gate traffic: about 75 inbound and 110 outbound trucks/day on average, about 230/day in the high season (Apr–Oct, ×1.3). 40% of arrivals come between 07:00 and 10:00.
- One weighing takes 2–4 min. Loading a bulk tanker takes 15 min; loading bagged cement 40 min; tipping a load 8 min.
- Shifts: the kiln runs 24/7 in two 12 h shifts (08–20 and 20–08). Bulk dispatch runs 24/7; bagged dispatch only 08–20.

| Material | t/day | Road share | Truck type | Payload t | Tare t | Trucks/day |
|---|---|---|---|---|---|---|
| Limestone (internal haul) | 4,950 | own quarry | off-road dump truck | 40 | 30 | 125 trips |
| Clay/loam | 1,150 | 100% | tipper semi-trailer | 24 | 16 | 46 |
| Iron additive | 180 | 100% | tipper semi-trailer | 24 | 16 | 7 |
| Gypsum | 205 | 100% | tipper semi-trailer | 24 | 16 | 8 |
| Coal | 600 | 30% | tipper semi-trailer | 25 | 16 | 7 |
| Slag/ash | 400 | 50% | tipper semi-trailer | 25 | 16 | 8 |
| Bulk cement (out) | 2,050 | 60% of output | tanker 30–35 m³ | 26 | 14.5 | 79 |
| Bagged cement (out) | 680 | | flatbed, 50 kg bags | 22 | 15 | 31 |

**Waybill fields** (combined from paper TTN, ESUTD e-TTN and SNT):
- **Document:** number, date, type (TTN / e-TTN / SNT), ESUTD/SNT registration number, contract number and date.
- **Parties:** shipper (name, BIN), consignee (name, BIN), carrier (name, BIN/IIN), payer.
- **Vehicle and driver:** make, tractor plate, trailer plate, driver full name, driver IIN, phone.
- **Route:** loading address, unloading address, planned date.
- **Cargo lines:** name, product code, HS code, unit, quantity or bag count, net mass in t, gross mass in t, packaging, hazardous flag.
- **Weighing:** gross, tare, net, scale ID, timestamps, photo IDs.
- **Status times:** arrival and departure at loading and unloading; signatures (ЭЦП) of shipper, carrier and consignee.