# Music: approved JioSaavn editorial lists

The lists `config/music.yaml` `tags.lists` reads (`jiosaavn-tags.md` §4.1). Lists are trusted by playlist ID; songs come
from whatever JioSaavn's editors put in them.

**Picked 2026-12-06 by Claude at the user's request** ("pick 2 to 3 for each"), from the candidate table below
(`pnpm music tag-candidates`, run the same day). For the user's review: change an ID in config, then run
`pnpm music tags`.

## Rules used to pick

- **Editorial only:** owned by JioSaavn's editors (`phulki_user`), in the tag's language.
- **Evergreen titles only:** no year lists ("Dance Hits 2025"), which stop changing when the year ends, and no decade
  lists ("90s Dance Dhamaaka"), which hold pre-2005 songs we don't have.
- **Most of our songs first**, then variety of era; no lists built around one film ("Dhurandhar Gym Mode On") or one
  artist ("Dance With Hrithik Roshan", "KK's Dance Hits").
- Enough together for a full tile (50).

## Picks

| Tag | Language | List ID | Title | Ours | Why |
| --- | --- | --- | --- | --- | --- |
| Dance | Hindi | 932189657 | Best Of Dance - Hindi | 44 | Most matches; all eras |
| Dance | Hindi | 1223131249 | Bollywood Dance Songs | 19 | Recent hits (Stree 2, Azaad) |
| Dance | Hindi | 50149086 | Dance Dhamaal | 17 | Mixed eras (Kajra Re to Gadar 2) |
| Dance | Telugu | 1047354449 | Best Of Dance - Telugu | 28 | Recent and 2010s |
| Dance | Telugu | 83440681 | Dance Queens | 29 | Item and dance numbers, all eras |
| Dance | Telugu | 1217659602 | Jaragandi Dance Hits | 17 | 2020s hits |
| Workout | Hindi | 1200360637 | Bollywood Workout Hits | 41 | Most matches |
| Workout | Hindi | 111163065 | Workout - 1 Hour | 19 | Mixed eras |
| Workout | Hindi | 156710699 | Bollywood Rock - Workout Mix | 16 | Rock side (Rockstar, Udta Punjab) |
| Workout | Telugu | 767984632 | Workout from Home - Telugu | 29 | Most matches |
| Workout | Telugu | 83443718 | Gym Jam | 21 | Recent mass numbers (Pushpa, Devara) |
| Road trip | Hindi | 1200336568 | Main Nikla Gaddi Leke - Road Trip Hits | 39 | Most matches |
| Road trip | Hindi | 1771852 | Road Trip | 15 | The only other editorial list with our songs |
| Road trip | Telugu | 1074896894 | Drive Beats | 29 | Most matches |
| Road trip | Telugu | 767702863 | Spring Road Trip - Telugu | 21 | The only other editorial list with our songs |

Hindi and Telugu Road trip and Telugu Workout have only two usable editorial lists each.

## Year lists and travel lists for Home's Moods row (picked 2026-12-06)

Added by Claude for `mood-corrections-and-tag-moods.md` B.2, from the second candidate run below (which also searches
each year of the Moods range, 2020–2025). The user can swap any ID.

**Rules added:** JioSaavn's own year lists ("Dance Hits 2023") are allowed for years in the Moods range; a finished
year's list staying frozen is fine. Only lists that are a year's songs: "New Year Dance Dhamaka 2025" (1296264542) is a
party list of mostly older songs (Kala Chashma, Laila Main Laila), so it is left out. Road trip takes lists actually
about travel, never general hit lists. Next year's lists ("Dance Hits 2026": Hindi 1302010191, Telugu 1302089381) join
in January, when 2026 enters the Moods range.

| Tag | Language | List ID | Title | Ours | Why |
| --- | --- | --- | --- | --- | --- |
| Dance | Hindi | 812489909 | Dance Hits 2020 - Hindi | 11 | Year list, Moods range |
| Dance | Hindi | 944760511 | Dance Hits 2021 - Hindi | 9 | Year list, Moods range |
| Dance | Hindi | 1065031646 | Dance Hits 2022 - Hindi | 7 | Year list, Moods range |
| Dance | Hindi | 1179504962 | Dance Hits 2023 - Hindi | 15 | Year list, Moods range (found by the year search) |
| Dance | Hindi | 1219706999 | Dance Hits 2024 - Hindi | 12 | Year list, Moods range |
| Dance | Hindi | 1265128038 | Dance Hits 2025 - Hindi | 12 | Year list, Moods range |
| Dance | Telugu | 946119477 | Dance Hits 2021 - Telugu | 10 | Year list, Moods range |
| Dance | Telugu | 1065197945 | Dance Hits 2022 - Telugu | 12 | Year list, Moods range |
| Dance | Telugu | 1181117448 | Dance Hits 2023 - Telugu | 11 | Year list, Moods range |
| Dance | Telugu | 1219777906 | Dance Hits 2024 - Telugu | 11 | Year list, Moods range |
| Dance | Telugu | 1265173250 | Dance Hits 2025 - Telugu | 8 | Year list, Moods range |
| Road trip | Hindi | 158222668 | Hum Tum Aur Longdrives | 11 | Travel list |
| Road trip | Hindi | 581031309 | Car Mein Bass Baja | 5 | Travel list |
| Road trip | Hindi | 372014977 | Baarish Aur Longdrive | 9 | Travel list |
| Road trip | Hindi | 158201787 | Solo Safarnama | 11 | Travel list |
| Road trip | Telugu | 83447013 | Hit the Road | 19 | Travel list |
| Road trip | Telugu | 1269084691 | Travel Cheddam | 10 | Travel list |

Not found: a Telugu Dance 2020 list; any Workout or Road trip year list (searched "workout <year>", "gym <year>",
"road trip hits <year>", "road trip <year>" for 2020–2025); "Haaye Honeymoon" (named in the plan; JioSaavn search
returns only a Marathi honeymoon list). The travel lists were looked up by title, as `tag-candidates`' Road trip terms
don't return them.

**After the refresh** (`pnpm music tags`, 2026-12-06), songs in the Moods range, before → after: Hindi Dance 16 → 71,
Workout 34 → 34, Road trip 13 → 18; Telugu Dance 39 → 75, Workout 16 → 16, Road trip 29 → 38. All years: Hindi Dance
127, Workout 72, Road trip 72; Telugu Dance 108, Workout 50, Road trip 75.

## Candidate tables with year search (2026-12-06, second run)

"year N, Moods range" labels a year list for a year Home's Moods row covers.

### hindi · dance

| List ID | Title | Songs | Ours | Top matches |
| --- | --- | --- | --- | --- |
| 932189657 | Best Of Dance - Hindi (configured) | 50 | 44 | Jhoome Jo Pathaan (Pathaan) · Aankh Marey (Simmba) · Kala Chashma (Baar Baar Dekho) · Galti Se Mistake (Jagga Jasoos) · Hookah Bar (Khiladi 786) |
| 109885640 | Dance Hits - 2017 - Hindi (year 2017) | 29 | 26 | Galti Se Mistake (Jagga Jasoos) · Laila Main Laila (Raees) · Badri Ki Dulhania (Title Track) (Badrinath Ki Dulhania) · Main Tera Boyfriend (Raabta) · Hawa Hawa (Mubarakan) |
| 784363 | Dance Hits 2016 - Hindi (year 2016) | 38 | 26 | Kala Chashma (Baar Baar Dekho) · Laila Main Laila (Raees) · Nashe Si Chadh Gayi (Befikre) · Nachange Saari Raat (Junooniyat) · The Humma Song (Ok Jaanu) |
| 1223131249 | Bollywood Dance Songs (configured) | 37 | 19 | Aaj Ki Raat (Stree 2) · Uyi Amma (Azaad) · What Jhumka ? (From "Rocky Aur Rani Kii Prem Kahaani") (Rocky Aur Rani Kii Prem Kahaani) · Kiya Kiya (Welcome) · Ucha Lamba Kad (Welcome) |
| 158229653 | 2000s Dance Dhamaaka | 30 | 18 | Kajra Re (Bunty Aur Babli) · Jhalak Dikhla Ja (Aksar) · Soni De Nakhre (Partner) · Dance Pe Chance (Rab Ne Bana Di Jodi) · Kiya Kiya (Welcome) |
| 1296264542 | New Year Dance Dhamaka 2025 (year 2025, Moods range) | 20 | 17 | Kala Chashma (Baar Baar Dekho) · Laila Main Laila (Raees) · Uyi Amma (Azaad) · Sauda Khara Khara (Good Newwz) · Main Nikla Gaddi Leke (Gadar 2) |
| 50149086 | Dance Dhamaal  (configured) | 26 | 17 | Kajra Re (Bunty Aur Babli) · Param Sundari (Mimi) · Chikni Chameli (Agneepath) · Main Nikla Gaddi Leke (Gadar 2) · Sweety Tera Drama (Bareilly Ki Barfi) |
| 1179504962 | Dance Hits 2023 - Hindi (year 2023, Moods range) | 20 | 15 | Jhoome Jo Pathaan (Pathaan) · Besharam Rang (Pathaan) · Main Nikla Gaddi Leke (Gadar 2) · Leke Prabhu Ka Naam (Tiger 3) · Pyaar Hota Kayi Baar Hai (Tu Jhoothi Main Makkaar) |
| 1133415064 | Dance With Hrithik Roshan | 20 | 12 | Jai Jai Shivshankar (War) · Ghungroo (War) · Bang Bang (Bang Bang!) · Tu Meri (Bang Bang!) · Dil Laga Na (Dhoom 2) |
| 1219706999 | Dance Hits 2024 - Hindi (year 2024, Moods range) | 18 | 12 | Aaj Ki Raat (Stree 2) · Aayi Nai (Stree 2) · Teri Baaton Mein Aisa Uljha Jiya Title Song (Teri Baaton Mein Aisa Uljha Jiya) · Tauba Tauba (Bad Newz) · Mere Mehboob (Vicky Vidya Ka Woh Wala Video) |
| 1265128038 | Dance Hits 2025 - Hindi (year 2025, Moods range) | 20 | 12 | Shararat (Dhurandhar) · Laal Pari (Housefull 5) · Uyi Amma (Azaad) · Nasha (Raid 2) · Lutt Le Gaya (Dhurandhar) |
| 1218898195 | Dance Hits | 22 | 11 | Aaj Ki Raat (Stree 2) · Aayi Nai (Stree 2) · Tauba Tauba (Bad Newz) · What Jhumka ? (From "Rocky Aur Rani Kii Prem Kahaani") (Rocky Aur Rani Kii Prem Kahaani) · Mere Mehboob Mere Sanam (Bad Newz) |
| 812489909 | Dance Hits 2020 - Hindi (year 2020, Moods range) | 22 | 11 | Muqabla (Street Dancer 3D) · Illegal Weapon 2.0 (Street Dancer 3D) · Mummy Nu Pasand (From "Jai Mummy Di") (Jai Mummy Di) · BurjKhalifa (Laxmii) · Sawan Mein Lag Gayi Aag (Ginny Weds Sunny) |
| 1302010191 | Dance Hits 2026 - Hindi (year 2026) | 16 | 10 | Ucha Lamba Kad Forever (Welcome To The Jungle) · Bandhu 2.0 (Cocktail 2) · Ram Ji Aake Bhala Karenge (Bhooth Bangla) · TAMMA TAMMA (Dhurandhar: The Revenge) · Paan Ki Dukaan (O'Romeo) |
| 944760511 | Dance Hits 2021 - Hindi (year 2021, Moods range) | 21 | 9 | Param Sundari (Mimi) · Nadiyon Paar (Let the Music Play Again) (Roohi) · Seeti Maar (Radhe) · Panghat (Roohi) · Har Funn Maula (Koi Jaane Na) |
| 1065031646 | Dance Hits 2022 - Hindi (year 2022, Moods range) | 19 | 7 | Bhool Bhulaiyaa 2 Title Track (Bhool Bhulaiyaa 2) · Manike (Thank God) · Dholida (Gangubai Kathiawadi) · Rangisari (JugJugg Jeeyo) · Firecracker (Jayeshbhai Jordaar) |
| 1074691540 | KK's Dance Hits | 19 | 7 | Tune Maari Entriyaan (Gunday) · India Waale (Happy New Year) · Make Some Noise For The Desi Boyz (Desi Boyz) · Ab Toh Forever (Ta Ra Rum Pum) · Dus Bahane (Dus) |
| 153668826 | Baarish Aur Dance | 18 | 7 | Cham Cham (feat. Monali Thakur) (Baaghi) · Sawan Mein Lag Gayi Aag (Ginny Weds Sunny) · Barso Re (Guru) · Gale Lag Ja (Version 1) (De Dana Dan) · Laga Prem Rog (Maine Pyaar Kyun Kiya?) |
| 1223124992 | 90s Bollywood Dance (dated) | 0 | 0 |  |
| 154546827 | 90s Dance Dhamaaka (dated) | 27 | 0 |  |
| 3332013 | 70s Dance Dhamaaka (dated) | 18 | 0 |  |
| 3332154 | 80s Dance Dhamaaka (dated) | 19 | 0 |  |

### hindi · workout

| List ID | Title | Songs | Ours | Top matches |
| --- | --- | --- | --- | --- |
| 1200360637 | Bollywood Workout Hits (configured) | 51 | 41 | Jhoome Jo Pathaan (Pathaan) · Besharam Rang (Pathaan) · Muqabla (Street Dancer 3D) · Illegal Weapon 2.0 (Street Dancer 3D) · BamBholle (Laxmii) |
| 111163065 | Workout - 1 Hour (configured) | 25 | 19 | Jhoome Jo Pathaan (Pathaan) · Kala Chashma (Baar Baar Dekho) · Galti Se Mistake (Jagga Jasoos) · Shaitan Ka Saala (Housefull 4) · Jai Jai Shivshankar (War) |
| 156710699 | Bollywood Rock - Workout Mix (configured) | 27 | 16 | Ud-daa Punjab (Udta Punjab) · Saadda Haq (Featuring Orianthi Panagaris On Guitars) (Rockstar) · Pareshaan (Ishaqzaade) · Bande (Vikram Vedha) · Toofaan Title Track (Toofaan) |
| 1298559178 | Dhurandhar Gym Mode On | 19 | 14 | Shararat (Dhurandhar) · Tauba Tauba (Bad Newz) · Gehra Hua (Dhurandhar) · Dhurandhar - Title Track (Dhurandhar) · Ishq Jalakar - Karvaan (Dhurandhar) |

### hindi · road_trip

| List ID | Title | Songs | Ours | Top matches |
| --- | --- | --- | --- | --- |
| 1200336568 | Main Nikla Gaddi Leke - Road Trip Hits (configured) | 48 | 39 | Ve Maahi (Kesari) · Makhna (Drive) · Apna Bana Le (Bhediya) · Zaalima (Raees) · Kalank (Title Track) (Kalank) |
| 1771852 | Road Trip (configured) | 24 | 15 | Malang (Title Track) (Malang) · Patakha Guddi (Female Version) (Highway) · Ilahi (Yeh Jawaani Hai Deewani) · Love You Zindagi (Dear Zindagi) · Khaabon Ke Parinday (Zindagi Na Milegi Dobara) |
| 1267014088 | Virtual Late-Night Drive - Carvaan Select | 19 | 0 |  |
| 1297068696 | Late Night Drive - Carvaan Select | 19 | 0 |  |

### telugu · dance

| List ID | Title | Songs | Ours | Top matches |
| --- | --- | --- | --- | --- |
| 623521656 | Decade Of 2010s : Dance - Telugu | 45 | 32 | Vachinde (Fidaa) · Seeti Maar (DJ: Duvvada Jagannadham) · Dimaak Kharaab (iSmart Shankar) · Ismart Title Song (iSmart Shankar) · Love Dhebba (Nannaku Prematho...) |
| 83440681 | Dance Queens (configured) | 43 | 29 | Oo Antava Oo Oo Antava (Pushpa: The Rise) · Blockbuster (Sarrainodu) · Jigelu Rani (Rangasthalam) · Ra Ra Reddy I Am Ready (Macherla Niyojakavargam) · Daang Daang (Sarileru Neekevvaru) |
| 1047354449 | Best Of Dance - Telugu (configured) | 48 | 28 | Kurchi Madathapetti (Guntur Kaaram) · Oo Antava Oo Oo Antava (Pushpa: The Rise) · Tillu Anna DJ Pedithe (DJ Tillu) · Saranga Dariya (Love Story) · Seeti Maar (DJ: Duvvada Jagannadham) |
| 47515656 | Dance Hits 2016 - Telugu (year 2016) | 37 | 22 | Blockbuster (Sarrainodu) · Ammadu Let's Do Kummudu (Khaidi No. 150) · Love Dhebba (Nannaku Prematho...) · Sarrainodu (Sarrainodu) · Private Party (Sarrainodu) |
| 119552418 | Telugu Dance Hits - 2017 (year 2017) | 29 | 20 | Vachinde (Fidaa) · Seeti Maar (DJ: Duvvada Jagannadham) · Gudilo Badilo Madilo (DJ: Duvvada Jagannadham) · Bombhaat (LIE) · Box Baddhalai Poye (DJ: Duvvada Jagannadham) |
| 1217659602 | Jaragandi Dance Hits  (configured) | 23 | 17 | Kalaavathi (Sarkaru Vaari Paata) · Gundellonaa (Ori Devuda..!) · Chamkeela Angeelesi (Dasara) · Ma Ma Mahesha (Sarkaru Vaari Paata) · Almost Padipoyindhe Pilla (Das Ka Dhamki) |
| 836044428 | 2000s Dance Hits - Telugu | 50 | 17 | Yamaho Yama (Chirutha) · Oorugalle (Sainikudu) · Maha Muddu (Jai Chiranjeeva) · Bommali (Billa) · Yeh Oore Chinadana (Bhadra) |
| 1065197945 | Dance Hits 2022 - Telugu (year 2022, Moods range) | 19 | 12 | Tillu Anna DJ Pedithe (DJ Tillu) · Gundellonaa (Ori Devuda..!) · Ma Ma Mahesha (Sarkaru Vaari Paata) · Ra Ra Reddy I Am Ready (Macherla Niyojakavargam) · Bullet Song (The Warriorr) |
| 1181117448 | Dance Hits 2023 - Telugu (year 2023, Moods range) | 17 | 11 | College Papa (MAD) · Boss Party (Waltair Veerayya) · Poonakaalu Loading (Waltair Veerayya) · Jai Balayya Mass Anthem (Veera Simha Reddy) · Nee Chuttu Chuttu (Skanda) |
| 1219777906 | Dance Hits 2024 - Telugu (year 2024, Moods range) | 19 | 11 | Kurchi Madathapetti (Guntur Kaaram) · Ayudha Pooja - Telugu (Devara: Part 1) · Fear Song - Telugu (Devara: Part 1) · Gumma (Ambajipeta Marriage Band) · Pushpa Pushpa (Telugu) (Pushpa 2 - The Rule) |
| 394808457 | Dance Hits 2019 - Telugu (year 2019) | 12 | 10 | Choti Choti Baatein (Maharshi) · Paala Pitta (Maharshi) · Oh Baby (Oh! Baby) · Changu Bhala (Oh! Baby) · Nuvve Samastham (Maharshi) |
| 83439247 | Dance Cheddam | 29 | 10 | College Papa (MAD) · Gira Gira Gingiraagirey (Champion) · Irumudi Kattu (Irumudi) · Vaammo Vaayyo (Bhartha Mahasayulaku Wignyapthi) · Karthika Deepam Remix Song (Bhartha Mahasayulaku Wignyapthi) |
| 946119477 | Dance Hits 2021 - Telugu (year 2021, Moods range) | 20 | 10 | Saranga Dariya (Love Story) · Saami Saami (Pushpa: The Rise) · Daakko Daakko Meka (Pushpa: The Rise) · Jwala Reddy (Seetimaarr) · Dinchak (Red) |
| 1302089381 | Dance Hits 2026 - Telugu (year 2026) | 18 | 9 | Hellallallo (Peddi) · Rai Rai Raa Raa (Peddi) · Thippukuntannav (Band Melam) · Vaammo Vaayyo (Bhartha Mahasayulaku Wignyapthi) · Hook Step (Mana ShankaraVaraPrasad Garu) |
| 1265173250 | Dance Hits 2025 - Telugu (year 2025, Moods range) | 27 | 8 | Viral Vayyari (Junior) · Dekhlenge Saala (Ustaad Bhagat Singh) · Adhi Dha Surprisu (Robinhood) · Poyiraa Mama (Kuberaa) · Jajikaya Jajikaya (Akhanda 2: Thaandavam) |
| 385718619 | Rain Dance Beats - Telugu | 31 | 6 | Gundellonaa (Ori Devuda..!) · Chamkeela Angeelesi (Dasara) · Hey Pillagaada (Fidaa) · Swathilo Muthyamantha (Bangaru Bullodu) · Dhaari Choodu (Krishnarjuna Yudham) |
| 1259504208 | 60s Dance Hits - Telugu (dated) | 22 | 0 |  |
| 1265870330 | Telugu Dance Hits | 21 | 0 |  |

### telugu · workout

| List ID | Title | Songs | Ours | Top matches |
| --- | --- | --- | --- | --- |
| 767984632 | Workout from Home - Telugu (configured) | 41 | 29 | Vachinde (Fidaa) · Seeti Maar (DJ: Duvvada Jagannadham) · Ismart Title Song (iSmart Shankar) · Blockbuster (Sarrainodu) · Mind Block (Sarileru Neekevvaru) |
| 83443718 | Gym Jam (configured) | 45 | 21 | Eyy Bidda Idhi Naa Adda (Pushpa: The Rise) · Daakko Daakko Meka (Pushpa: The Rise) · Fear Song - Telugu (Devara: Part 1) · Sarkaru Raa (Daaku Maharaaj) · Dhruva Dhruva (Dhruva) |

### telugu · road_trip

| List ID | Title | Songs | Ours | Top matches |
| --- | --- | --- | --- | --- |
| 1074896894 | Drive Beats (configured) | 47 | 29 | Tillu Anna DJ Pedithe (DJ Tillu) · Saami Saami (Pushpa: The Rise) · Ma Ma Mahesha (Sarkaru Vaari Paata) · Ra Ra Reddy I Am Ready (Macherla Niyojakavargam) · Bullet Song (The Warriorr) |
| 767702863 | Spring Road Trip - Telugu (configured) | 47 | 21 | Nee Kallalona (Jai Lava Kusa) · Ninnila (Tholi Prema) · Guruvaram (Kirrak Party) · Box Baddhalai Poye (DJ: Duvvada Jagannadham) · Mandaara (Bhaagamathie) |

## Candidate tables (2026-12-06, first run)

"Ours" counts our shown songs the list matches by the shipped rules (`jiosaavn-tags.md` §5.3). "dated" flags year or
decade lists.

### hindi · dance

| List ID | Title | Songs | Ours | Top matches |
| --- | --- | --- | --- | --- |
| 932189657 | Best Of Dance - Hindi | 50 | 44 | Jhoome Jo Pathaan (Pathaan) · Aankh Marey (Simmba) · Kala Chashma (Baar Baar Dekho) · Galti Se Mistake (Jagga Jasoos) · Hookah Bar (Khiladi 786) |
| 109885640 | Dance Hits - 2017 - Hindi (dated) | 29 | 26 | Galti Se Mistake (Jagga Jasoos) · Laila Main Laila (Raees) · Badri Ki Dulhania (Title Track) (Badrinath Ki Dulhania) · Main Tera Boyfriend (Raabta) · Hawa Hawa (Mubarakan) |
| 784363 | Dance Hits 2016 - Hindi (dated) | 38 | 26 | Kala Chashma (Baar Baar Dekho) · Laila Main Laila (Raees) · Nashe Si Chadh Gayi (Befikre) · Nachange Saari Raat (Junooniyat) · The Humma Song (Ok Jaanu) |
| 1223131249 | Bollywood Dance Songs | 37 | 19 | Aaj Ki Raat (Stree 2) · Uyi Amma (Azaad) · What Jhumka ? (From "Rocky Aur Rani Kii Prem Kahaani") (Rocky Aur Rani Kii Prem Kahaani) · Kiya Kiya (Welcome) · Ucha Lamba Kad (Welcome) |
| 158229653 | 2000s Dance Dhamaaka | 30 | 18 | Kajra Re (Bunty Aur Babli) · Jhalak Dikhla Ja (Aksar) · Soni De Nakhre (Partner) · Dance Pe Chance (Rab Ne Bana Di Jodi) · Kiya Kiya (Welcome) |
| 50149086 | Dance Dhamaal  | 26 | 17 | Kajra Re (Bunty Aur Babli) · Param Sundari (Mimi) · Chikni Chameli (Agneepath) · Main Nikla Gaddi Leke (Gadar 2) · Sweety Tera Drama (Bareilly Ki Barfi) |
| 1133415064 | Dance With Hrithik Roshan | 20 | 12 | Jai Jai Shivshankar (War) · Ghungroo (War) · Bang Bang (Bang Bang!) · Tu Meri (Bang Bang!) · Dil Laga Na (Dhoom 2) |
| 1219706999 | Dance Hits 2024 - Hindi (dated) | 18 | 12 | Aaj Ki Raat (Stree 2) · Aayi Nai (Stree 2) · Teri Baaton Mein Aisa Uljha Jiya Title Song (Teri Baaton Mein Aisa Uljha Jiya) · Tauba Tauba (Bad Newz) · Mere Mehboob (Vicky Vidya Ka Woh Wala Video) |
| 1265128038 | Dance Hits 2025 - Hindi (dated) | 20 | 12 | Shararat (Dhurandhar) · Laal Pari (Housefull 5) · Uyi Amma (Azaad) · Nasha (Raid 2) · Lutt Le Gaya (Dhurandhar) |
| 1218898195 | Dance Hits | 22 | 11 | Aaj Ki Raat (Stree 2) · Aayi Nai (Stree 2) · Tauba Tauba (Bad Newz) · What Jhumka ? (From "Rocky Aur Rani Kii Prem Kahaani") (Rocky Aur Rani Kii Prem Kahaani) · Mere Mehboob Mere Sanam (Bad Newz) |
| 812489909 | Dance Hits 2020 - Hindi (dated) | 22 | 11 | Muqabla (Street Dancer 3D) · Illegal Weapon 2.0 (Street Dancer 3D) · Mummy Nu Pasand (From "Jai Mummy Di") (Jai Mummy Di) · BurjKhalifa (Laxmii) · Sawan Mein Lag Gayi Aag (Ginny Weds Sunny) |
| 1302010191 | Dance Hits 2026 - Hindi (dated) | 16 | 10 | Ucha Lamba Kad Forever (Welcome To The Jungle) · Bandhu 2.0 (Cocktail 2) · Ram Ji Aake Bhala Karenge (Bhooth Bangla) · TAMMA TAMMA (Dhurandhar: The Revenge) · Paan Ki Dukaan (O'Romeo) |
| 944760511 | Dance Hits 2021 - Hindi (dated) | 21 | 9 | Param Sundari (Mimi) · Nadiyon Paar (Let the Music Play Again) (Roohi) · Seeti Maar (Radhe) · Panghat (Roohi) · Har Funn Maula (Koi Jaane Na) |
| 1065031646 | Dance Hits 2022 - Hindi (dated) | 19 | 7 | Bhool Bhulaiyaa 2 Title Track (Bhool Bhulaiyaa 2) · Manike (Thank God) · Dholida (Gangubai Kathiawadi) · Rangisari (JugJugg Jeeyo) · Firecracker (Jayeshbhai Jordaar) |
| 1074691540 | KK's Dance Hits | 19 | 7 | Tune Maari Entriyaan (Gunday) · India Waale (Happy New Year) · Make Some Noise For The Desi Boyz (Desi Boyz) · Ab Toh Forever (Ta Ra Rum Pum) · Dus Bahane (Dus) |
| 153668826 | Baarish Aur Dance | 18 | 7 | Cham Cham (feat. Monali Thakur) (Baaghi) · Sawan Mein Lag Gayi Aag (Ginny Weds Sunny) · Barso Re (Guru) · Gale Lag Ja (Version 1) (De Dana Dan) · Laga Prem Rog (Maine Pyaar Kyun Kiya?) |
| 1223124992 | 90s Bollywood Dance (dated) | 0 | 0 |  |
| 154546827 | 90s Dance Dhamaaka (dated) | 27 | 0 |  |
| 3332013 | 70s Dance Dhamaaka (dated) | 18 | 0 |  |
| 3332154 | 80s Dance Dhamaaka (dated) | 19 | 0 |  |

### hindi · workout

| List ID | Title | Songs | Ours | Top matches |
| --- | --- | --- | --- | --- |
| 1200360637 | Bollywood Workout Hits | 51 | 41 | Jhoome Jo Pathaan (Pathaan) · Besharam Rang (Pathaan) · Muqabla (Street Dancer 3D) · Illegal Weapon 2.0 (Street Dancer 3D) · BamBholle (Laxmii) |
| 111163065 | Workout - 1 Hour | 25 | 19 | Jhoome Jo Pathaan (Pathaan) · Kala Chashma (Baar Baar Dekho) · Galti Se Mistake (Jagga Jasoos) · Shaitan Ka Saala (Housefull 4) · Jai Jai Shivshankar (War) |
| 156710699 | Bollywood Rock - Workout Mix | 27 | 16 | Ud-daa Punjab (Udta Punjab) · Saadda Haq (Featuring Orianthi Panagaris On Guitars) (Rockstar) · Pareshaan (Ishaqzaade) · Bande (Vikram Vedha) · Toofaan Title Track (Toofaan) |
| 1298559178 | Dhurandhar Gym Mode On | 19 | 14 | Shararat (Dhurandhar) · Tauba Tauba (Bad Newz) · Gehra Hua (Dhurandhar) · Dhurandhar - Title Track (Dhurandhar) · Ishq Jalakar - Karvaan (Dhurandhar) |

### hindi · road_trip

| List ID | Title | Songs | Ours | Top matches |
| --- | --- | --- | --- | --- |
| 1200336568 | Main Nikla Gaddi Leke - Road Trip Hits | 48 | 39 | Ve Maahi (Kesari) · Makhna (Drive) · Apna Bana Le (Bhediya) · Zaalima (Raees) · Kalank (Title Track) (Kalank) |
| 1771852 | Road Trip | 24 | 15 | Malang (Title Track) (Malang) · Patakha Guddi (Female Version) (Highway) · Ilahi (Yeh Jawaani Hai Deewani) · Love You Zindagi (Dear Zindagi) · Khaabon Ke Parinday (Zindagi Na Milegi Dobara) |
| 1267014088 | Virtual Late-Night Drive - Carvaan Select | 19 | 0 |  |
| 1297068696 | Late Night Drive - Carvaan Select | 19 | 0 |  |

### telugu · dance

| List ID | Title | Songs | Ours | Top matches |
| --- | --- | --- | --- | --- |
| 623521656 | Decade Of 2010s : Dance - Telugu | 45 | 32 | Vachinde (Fidaa) · Seeti Maar (DJ: Duvvada Jagannadham) · Dimaak Kharaab (iSmart Shankar) · Ismart Title Song (iSmart Shankar) · Love Dhebba (Nannaku Prematho...) |
| 83440681 | Dance Queens | 43 | 29 | Oo Antava Oo Oo Antava (Pushpa: The Rise) · Blockbuster (Sarrainodu) · Jigelu Rani (Rangasthalam) · Ra Ra Reddy I Am Ready (Macherla Niyojakavargam) · Daang Daang (Sarileru Neekevvaru) |
| 1047354449 | Best Of Dance - Telugu | 48 | 28 | Kurchi Madathapetti (Guntur Kaaram) · Oo Antava Oo Oo Antava (Pushpa: The Rise) · Tillu Anna DJ Pedithe (DJ Tillu) · Saranga Dariya (Love Story) · Seeti Maar (DJ: Duvvada Jagannadham) |
| 47515656 | Dance Hits 2016 - Telugu (dated) | 37 | 22 | Blockbuster (Sarrainodu) · Ammadu Let's Do Kummudu (Khaidi No. 150) · Love Dhebba (Nannaku Prematho...) · Sarrainodu (Sarrainodu) · Private Party (Sarrainodu) |
| 119552418 | Telugu Dance Hits - 2017 (dated) | 29 | 20 | Vachinde (Fidaa) · Seeti Maar (DJ: Duvvada Jagannadham) · Gudilo Badilo Madilo (DJ: Duvvada Jagannadham) · Bombhaat (LIE) · Box Baddhalai Poye (DJ: Duvvada Jagannadham) |
| 1217659602 | Jaragandi Dance Hits  | 23 | 17 | Kalaavathi (Sarkaru Vaari Paata) · Gundellonaa (Ori Devuda..!) · Chamkeela Angeelesi (Dasara) · Ma Ma Mahesha (Sarkaru Vaari Paata) · Almost Padipoyindhe Pilla (Das Ka Dhamki) |
| 836044428 | 2000s Dance Hits - Telugu | 50 | 17 | Yamaho Yama (Chirutha) · Oorugalle (Sainikudu) · Maha Muddu (Jai Chiranjeeva) · Bommali (Billa) · Yeh Oore Chinadana (Bhadra) |
| 1065197945 | Dance Hits 2022 - Telugu (dated) | 19 | 12 | Tillu Anna DJ Pedithe (DJ Tillu) · Gundellonaa (Ori Devuda..!) · Ma Ma Mahesha (Sarkaru Vaari Paata) · Ra Ra Reddy I Am Ready (Macherla Niyojakavargam) · Bullet Song (The Warriorr) |
| 1181117448 | Dance Hits 2023 - Telugu (dated) | 17 | 11 | College Papa (MAD) · Boss Party (Waltair Veerayya) · Poonakaalu Loading (Waltair Veerayya) · Jai Balayya Mass Anthem (Veera Simha Reddy) · Nee Chuttu Chuttu (Skanda) |
| 1219777906 | Dance Hits 2024 - Telugu (dated) | 19 | 11 | Kurchi Madathapetti (Guntur Kaaram) · Ayudha Pooja - Telugu (Devara: Part 1) · Fear Song - Telugu (Devara: Part 1) · Gumma (Ambajipeta Marriage Band) · Pushpa Pushpa (Telugu) (Pushpa 2 - The Rule) |
| 394808457 | Dance Hits 2019 - Telugu (dated) | 12 | 10 | Choti Choti Baatein (Maharshi) · Paala Pitta (Maharshi) · Oh Baby (Oh! Baby) · Changu Bhala (Oh! Baby) · Nuvve Samastham (Maharshi) |
| 83439247 | Dance Cheddam | 29 | 10 | College Papa (MAD) · Gira Gira Gingiraagirey (Champion) · Irumudi Kattu (Irumudi) · Vaammo Vaayyo (Bhartha Mahasayulaku Wignyapthi) · Karthika Deepam Remix Song (Bhartha Mahasayulaku Wignyapthi) |
| 946119477 | Dance Hits 2021 - Telugu (dated) | 20 | 10 | Saranga Dariya (Love Story) · Saami Saami (Pushpa: The Rise) · Daakko Daakko Meka (Pushpa: The Rise) · Jwala Reddy (Seetimaarr) · Dinchak (Red) |
| 1302089381 | Dance Hits 2026 - Telugu (dated) | 18 | 9 | Hellallallo (Peddi) · Rai Rai Raa Raa (Peddi) · Thippukuntannav (Band Melam) · Vaammo Vaayyo (Bhartha Mahasayulaku Wignyapthi) · Hook Step (Mana ShankaraVaraPrasad Garu) |
| 1265173250 | Dance Hits 2025 - Telugu (dated) | 27 | 8 | Viral Vayyari (Junior) · Dekhlenge Saala (Ustaad Bhagat Singh) · Adhi Dha Surprisu (Robinhood) · Poyiraa Mama (Kuberaa) · Jajikaya Jajikaya (Akhanda 2: Thaandavam) |
| 385718619 | Rain Dance Beats - Telugu | 31 | 6 | Gundellonaa (Ori Devuda..!) · Chamkeela Angeelesi (Dasara) · Hey Pillagaada (Fidaa) · Swathilo Muthyamantha (Bangaru Bullodu) · Dhaari Choodu (Krishnarjuna Yudham) |
| 1259504208 | 60s Dance Hits - Telugu (dated) | 22 | 0 |  |
| 1265870330 | Telugu Dance Hits | 21 | 0 |  |

### telugu · workout

| List ID | Title | Songs | Ours | Top matches |
| --- | --- | --- | --- | --- |
| 767984632 | Workout from Home - Telugu | 41 | 29 | Vachinde (Fidaa) · Seeti Maar (DJ: Duvvada Jagannadham) · Ismart Title Song (iSmart Shankar) · Blockbuster (Sarrainodu) · Mind Block (Sarileru Neekevvaru) |
| 83443718 | Gym Jam | 45 | 21 | Eyy Bidda Idhi Naa Adda (Pushpa: The Rise) · Daakko Daakko Meka (Pushpa: The Rise) · Fear Song - Telugu (Devara: Part 1) · Sarkaru Raa (Daaku Maharaaj) · Dhruva Dhruva (Dhruva) |

### telugu · road_trip

| List ID | Title | Songs | Ours | Top matches |
| --- | --- | --- | --- | --- |
| 1074896894 | Drive Beats | 47 | 29 | Tillu Anna DJ Pedithe (DJ Tillu) · Saami Saami (Pushpa: The Rise) · Ma Ma Mahesha (Sarkaru Vaari Paata) · Ra Ra Reddy I Am Ready (Macherla Niyojakavargam) · Bullet Song (The Warriorr) |
| 767702863 | Spring Road Trip - Telugu | 47 | 21 | Nee Kallalona (Jai Lava Kusa) · Ninnila (Tholi Prema) · Guruvaram (Kirrak Party) · Box Baddhalai Poye (DJ: Duvvada Jagannadham) · Mandaara (Bhaagamathie) |
