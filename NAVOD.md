# Mapa přírody – jak ji zprovoznit

Aplikace je obyčejný web: stačí ho nahrát zdarma na GitHub Pages. Na iPhonu si ho pak přidáš na plochu a otevírá se jako aplikace (celá obrazovka, vlastní ikona, funguje i bez signálu). Synchronizaci mezi počítačem a mobilem zajišťuje bezplatná databáze Supabase.

Celé nastavení zabere asi 20 minut a dělá se jen jednou.

---

## 1. Nahrání na GitHub Pages (hosting zdarma)

1. Založ si účet na **github.com** (pokud ho nemáš).
2. Vpravo nahoře klikni na **+ → New repository**.
   - Repository name: `mapa-prirody`
   - Zvol **Public** (GitHub Pages zdarma vyžaduje veřejný repozitář; veřejný je jen kód aplikace, tvoje body a zápisky jsou v Supabase, ne na GitHubu).
   - Klikni na **Create repository**.
3. Na stránce nového repozitáře klikni na odkaz **uploading an existing file**.
4. Rozbal stažený zip a do okna **přetáhni všechno, co je uvnitř složky `mapa-prirody`** (soubory i podsložky `vendor` a `icons`, ne složku samotnou).
5. Dole klikni na **Commit changes**.
6. Jdi do **Settings → Pages**. U „Source“ zvol **Deploy from a branch**, branch **main**, složka **/ (root)** a klikni na **Save**.
7. Za minutu dvě se nahoře objeví adresa, např. `https://tvoje-jmeno.github.io/mapa-prirody/`. To je tvoje aplikace.

Aplikace už teď funguje, jen data ukládá zvlášť v každém zařízení. Synchronizaci přidáš v dalším kroku.

## 2. Synchronizace přes Supabase

1. Založ si účet na **supabase.com** a klikni na **New project**.
   - Name: `mapa-prirody`, region **Central EU (Frankfurt)**, heslo k databázi si ulož (aplikace ho nepotřebuje).
2. V projektu otevři vlevo **SQL Editor**, vlož celý obsah souboru `supabase.sql` a klikni na **Run**. Tím vznikne tabulka a pravidla, podle kterých každý uživatel vidí jen svá data.
3. Vlevo otevři **Authentication → URL Configuration** a do **Site URL** vlož adresu aplikace z kroku 1.7. Ulož.
4. Otevři **Project Settings → API** (nebo „Data API“) a zkopíruj si:
   - **Project URL** (např. `https://abcd1234.supabase.co`),
   - klíč **anon public** (dlouhý řetězec začínající `eyJ…`, případně nový typ klíče `sb_publishable_…`).
5. Na GitHubu v repozitáři otevři soubor **config.js**, klikni na tužku (Edit) a obě hodnoty vlož mezi uvozovky:
   ```js
   supabaseUrl: "https://abcd1234.supabase.co",
   supabaseAnonKey: "eyJ..."
   ```
   Klikni na **Commit changes**. Tento klíč je veřejný a je v pořádku ho tam mít; data chrání pravidla z kroku 2.
6. Otevři aplikaci, klikni na **Účet → Vytvořit účet** (e-mail a heslo). Přijde ti potvrzovací e-mail: klikni na odkaz a pak se v aplikaci **přihlas**.
7. Doporučuji pak v Supabase vypnout zakládání dalších účtů: **Authentication → Sign In / Providers → Allow new users to sign up → vypnout**. Do aplikace se tak dostaneš jen ty.

Bezplatný projekt Supabase se po týdnu bez používání uspí. Data nezmizí: stačí se přihlásit na supabase.com a kliknout na **Restore project**.

## 3. Na iPhonu

1. Otevři adresu aplikace v **Safari**.
2. Klepni na **Sdílet** (čtverec se šipkou) → **Přidat na plochu** → **Přidat**.
3. Spusť aplikaci z ikony na ploše a v ní se jednou přihlas přes **Účet**. Aplikace na ploše má vlastní úložiště, nezávislé na Safari, proto se musíš přihlásit přímo v ní.

## 4. Převod dat z mapy v Claude

Pokud sis už něco přidala do mapy v Claude: tam klikni na **Data → Kopírovat**, v nové aplikaci na **Data**, text vlož a klikni na **Importovat vložené**.

## 5. Úpravy aplikace později

Vylepšení řeš v Claude v projektu „Aplikace pro objevování přírody“: zdrojové soubory jsou uložené v projektu, takže na ně jde navázat v kterémkoli novém chatu. Stačí napsat, co chceš změnit.

Když ti pošlu novou verzi, nahraj změněné soubory stejně jako v kroku 1.3–1.5 (GitHub je přepíše). **Soubor `config.js` nepřepisuj** – je v něm tvůj klíč k Supabase (nová verze ho obsahuje prázdný). Telefon si novou verzi stáhne při příštím spuštění s internetem.

Pokud v claude.ai propojíš svůj GitHub (Nastavení → Konektory), můžu změny nahrávat rovnou já.

---

## Co aplikace umí

- **Měsíce**: nahoře vybíráš měsíc, mapa ukáže, co se kde v tu dobu dá vidět nebo zažít. U každého měsíce je počet bodů. Tlačítkem **Více měsíců** vybereš třeba červenec i srpen najednou (období dovolené).
- **Témata**: filtr „Všechna témata“ ukáže jen body k danému tématu (příroda, historie a civilizace, kultura, krajina, praktický tip). Bod má téma, když ho zaškrtneš ve formuláři nebo když k němu napíšeš zápisek s tímto tématem.
- **Okruh**: v záložce Okruh klepneš na „Moje poloha jako start“, uvidíš body v okolí se vzdáleností a tlačítkem + je přidáš. „Seřadit nejkratší cestou“ je seřadí, v mapě se ukáže trasa s čísly zastávek a odkaz ji otevře v Google Mapách (k jednotlivým zastávkám vede navigace v Apple Mapách). Okruhy se ukládají a synchronizují. Body můžeš do okruhu přidat i z mapy tlačítkem „Do okruhu“. Vzdálenosti jsou vzdušnou čarou.
- **Moje poloha**: kulaté tlačítko pod +/− v mapě.
- **Čtyři typy bodů**: Příroda (zelená), Akce (růžová), Místa (oranžová), Zajímavosti (fialová, pro historii a příběhy míst).
- **Zápisník**: ke každému bodu si přidáš zajímavosti s tématem (historie a civilizace, příroda, kultura…), se zdrojem, kde jsi to četla, a s odkazem. Tlačítko „Vložit shrnutí z Wikipedie“ ti předvyplní text. Záložka **Zápisník** ukazuje všechny zápisky, dá se v nich hledat a filtrovat podle tématu.
- **Podklad mapy** (vpravo nahoře): obyčejná mapa, satelit nebo terén.
- **Výskyty**: napiš druh (česky nebo latinsky) a aplikace z databáze **GBIF** ukáže skutečná pozorování ve zvoleném měsíci v aktuálním výřezu mapy, v pozadí celoroční hustotu. Kterékoli pozorování si můžeš uložit jako vlastní bod.
- **Data**: záloha do souboru, kopírování a import.

## Soubory

| Soubor | K čemu je |
|---|---|
| `index.html` | vzhled aplikace |
| `app.js` | logika (mapa, zápisník, synchronizace, GBIF) |
| `config.js` | adresa a klíč Supabase, **jediný soubor, který upravuješ** |
| `samples.json` | ukázkové body při prvním spuštění |
| `sw.js`, `manifest.webmanifest`, `icons/` | aby se dala přidat na plochu a fungovala offline |
| `vendor/` | knihovny (mapa Leaflet, Supabase) |
| `supabase.sql` | jednorázové nastavení databáze |
