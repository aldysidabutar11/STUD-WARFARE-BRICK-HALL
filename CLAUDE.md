# Stud Warfare — memori proyek untuk Claude Code

## Sumber kebenaran
- Spesifikasi lengkap: Stud_Warfare_Brick_Hall_GDD_v2.pdf (versi teks: stud_warfare_brick_hall_gdd_v2_0.md — hasil konversi, PDF menang bila beda).
  Keduanya HANYA lokal: di-.gitignore & tidak ikut di repo GitHub publik (github.com/aldysidabutar11/STUD-WARFARE-BRICK-HALL). Begitu juga Karakter/.
- BACA bagian yang disebut di prompt SEBELUM menulis kode.
- Semua angka gameplay hanya di src/config/gameConfig.ts dan src/config/weaponsData.ts (salinan verbatim §15 PDF),
  ditambah src/config/extraConfig.ts untuk angka dari prosa/tabel GDD yang tidak punya key di §15.
- Jangan mengubah nilai desain dari GDD tanpa persetujuan. Bila menemukan inkonsistensi, laporkan dulu.

## Perintah
- npm run dev        # dev server Vite (http://localhost:5173)
- npm run build      # typecheck + build produksi
- npm run test       # vitest (test vector GDD §16.1)
- npm run typecheck  # tsc --noEmit

## Konvensi WAJIB
- Three.js right-handed, Y-up. Depan karakter = -Z lokal, kanan = +X. Biru di Z negatif, Merah di Z positif.
- yaw = 0 menghadap -Z; forward = (-sin yaw, 0, -cos yaw); Euler kamera 'YXZ'; rotation.x positif = ayun ke depan.
- Satuan: 1 unit = 1 stud (~0.36 m); waktu dalam detik; sudut di config dalam derajat (degToRad di kode).
- Damage: Math.round(base * hitbox * falloff) dengan urutan perkalian tersebut.
- 100% prosedural: tidak ada file gambar/audio/model eksternal.
- Hot loop (fixedUpdate/update) tanpa alokasi objek baru bila memungkinkan: reuse Vector3/Quaternion sementara dan pool.
- Cek signature API Three.js/Rapier di node_modules/**/*.d.ts sebelum memakainya.
- localStorage hanya untuk settings (key: studwarfare.settings.v1). Pengecualian tunggal: sesi login akun `studwarfare.auth.v1`
  (dikelola Supabase Auth, wajib agar pemain tetap masuk; lihat "Akun & leaderboard").
- Alat uji & debug (panel `, window.__game/__ctx, ?autostart, ?signal=local, ?netlag/?netjitter/?netloss) hanya lewat
  `core/debugGate.DEBUG` = dev server atau `?debug=1` (keputusan pengguna 2026-12-02 demi keamanan; lihat "QA menyeluruh #2").

## Keputusan implementasi (menyimpang minimal dari teks PDF, dengan alasan)
- Layout map Brick Hall = layout ORISINAL (bukan replika map game lain): aturan §4 tetap dipakai
  (ukuran, lantai 0/10, ruang spawn, tangga 35°, aturan tinggi cover, rak 7-bagian + 144 buku, material, lampu),
  tetapi tengah map = jembatan kembar + rotunda bertiang dengan menara katalog. Graf nav dibuat ulang untuk layout ini.
- Dinding luar Utara/Selatan ditambahkan (manifest PDF hanya punya Barat/Timur; gambar 4.1/4.2 menggambarnya).
- Kode recoil §7.2 memakai CFG.combat.recoil.* (bentuk di §15.2 — §15 menang).
- KCC: integrasi vertikal parabola eksak (y += v·dt + ½·g·dt²) agar lulus test vector puncak lompat 1.383 ± 0.05;
  proyeksi lereng agar kecepatan di tangga sesuai §3.4. Gaya tempel tanah = 0 (dulu −0.5 u/s: membuat KCC sesekali membatalkan gerak
  horizontal di lantai datar) — lihat "Kehalusan lari".
- Kehalusan lari (laporan pemain 2026-11-26: "lari terasa cepat → tiba-tiba pelan → cepat lagi, terus seperti itu", online & offline,
  semua map; BUKAN jaringan — koreksi prediksi 0). Tiga sebab di PlayerController, semuanya terukur:
  1. `XCFG.player.groundStick` −0.5 → 0: komponen turun kecil di gerak KCC membuat Rapier sesekali menghitung gerak horizontal 0 di
     lantai DATAR (lantai sintetis 20/808 tick sprint; TDM 30 s: BH 125×, SY 241×, Boston 111× kecepatan → ±0 lalu akselerasi lagi
     ±0.15 s). Tetap menapak lewat snapToGround (0.5) + proyeksi lereng. `normalNudgeFactor` Rapier tidak menolong (diuji).
  2. "Dinding menahan → kecepatan nyata" kini hanya bila KCC menyentuh permukaan tak bisa didaki (`touchedWall`: normal1.y <
     cos maxSlopeClimb) — dulu kaki ramp (lereng) ikut memotong kecepatan ±40%.
  3. Lepas tanah TANPA lompat (puncak ramp: KCC melayang 2–4 tick; tepi lantai) → `airCap` = max(kecepatan horizontal saat lepas
     landas, 3.0·T) sesuai teks GDD §3.4 "batas kecepatan di udara = max(v_horizontal saat lepas landas, 3.0)" — dulu hanya diisi saat
     lompat, jadi sisa batas lama (bawaan 3.0) memotong sprint 11.5 → 3.0 u/s di setiap puncak tangga. Sprint juga berlaku selama
     waktu coyote (0.1 s, sama dengan coyote lompat; lompat menolkannya) → tidak ada penurunan ±13% saat melayang di puncak.
  Sesudah: TDM 30 s ketiga map 0 macet / 0 potongan, tangga Boston naik & turun konstan 11.48 u/s, online 0 koreksi (SY, Boston),
  489 test. Dijaga tests/runSmooth.test.ts (gagal dengan kode lama: lantai datar → 0, tangga → 3). Skrip lokal: pw/run_ground_bots.js
  (macet & potongan per map, `git stash` untuk sebelum/sesudah), pw/run_feel.js (online: koreksi + kecepatan layar/simulasi —
  pakai stempel waktu rAF, bukan performance.now()).
- Tabrakan karakter per tim (disetujui pengguna 2026-11-27, opsi A dari audit; menyimpang dari GDD §10.1 yang membuat semua CHAR saling
  menahan): bit keanggotaan kapsul dipecah `G.CHAR_BLUE` (0x0004) / `G.CHAR_RED` (0x0040); `G.CHAR` = keduanya (filter granat & pagar
  BARRIER tetap mengenai kedua tim). Kapsul `charGroups(team)` & query KCC `moveQuery(team)` (src/physics/groups.ts; tim dari `Entity`
  → `PlayerController`) hanya menahan karakter tim LAWAN → rekan setim saling tembus (pemain, bot, host, klien, boneka sama).
  Alasan (terukur, online 5v5, teman lari menembus rekan bot 6 s): koreksi prediksi BH 58 / SY 78 / Boston 63 (beda ≤ 0.43 u — klien
  melihat rekan ±0.1 s di masa lalu, host di posisi sekarang) → 0 di ketiga map. Musuh tetap saling menahan (berdesakan dengan musuh
  masih bisa memicu koreksi — jarang). Dijaga tests/runSmooth.test.ts (rekan tembus tanpa melambat, musuh menahan, bit grup).
- Klik kiri / kanan "nyangkut" (laporan teman pengguna 2026-12-01, main sebagai KLIEN online). Terukur sebelum (skrip lokal
  pw/click_pred.js [port] [map] [query]): klik cepat 0 peluru (diam & sprint), klik kanan sambil Shift ditahan ADS 0/90 frame, tiap klik
  kanan / lepas sambil jalan = 1 koreksi prediksi (10 dari 10, beda 0.044–0.051 > correctEps 0.04). Empat sebab, semuanya diperbaiki:
  1. `WeaponSystem`: peluru hanya keluar bila tombol MASIH ditahan saat senjata boleh menembak → tekan-lepas di antara dua frame (juga
     frame macet), klik sebelum jeda tembak habis, klik saat angkat senjata, klik saat sprint dimakan — padahal GDD §3.4 "menekan tembak
     saat sprint menghentikan sprint; peluru keluar 0.12 s kemudian". Kini penyangga klik `pressAt` (`XCFG.weapons.pressBuffer` 0.2 s;
     klik saat sprint / jeda sprint-ke-tembak dihitung dari saat senjata boleh menembak), dievaluasi per tembakan (klik cepat = tepat SATU
     peluru, juga AUTO), tarikan baru = tembakan pertama sekarang (tanpa "mengejar" beberapa peluru sekaligus), ganti senjata membuang klik.
  2. ADS ↔ sprint saling mengunci: ADS tidak bisa aktif selama sprint, sprint hanya kalah oleh ADS yang SUDAH aktif → `WeaponSystem.adsWant`
     (ADS diinginkan & mungkin: senjata api, tidak reload) → `PlayerController.fixedUpdate(dt, it, adsActive, aimWant)` menghentikan sprint
     (syarat sprint GDD §3.4 "tidak ADS" dibaca sebagai niat; reload tetap boleh sprint). Hanya manusia (bot `aimWant` false, perilaku lama).
  3. Sesudah klik kiri sprint tertahan `FIRE_PEND_TICKS` = ⌈(pressBuffer + sprintToFire) / fixedStep⌉ = 20 perintah (`Entity.firePend`,
     dihitung PER PERINTAH dari impuls tembak: lokal `Game.firePress` = `I.FIRE_P` klien) → klik cepat saat sprint tetap menghasilkan peluru.
  4. Online: host menjalankan tombol senjata pemain remote SESUDAH geraknya (afterStep), padahal klien memproses tombol itu di frame
     SEBELUM tick perintah yang membawanya → gerak prediksi klien memakai keadaan senjata satu perintah lebih baru (ADS, niat ADS, masak
     granat, pegang senjata) & posisi tembak host satu tick lebih maju. Kini `HostRep.take()`: frameFromCommand → `drive` (senjata) → niat
     gerak (cooking / wantFire / speedMult dari keadaan sesudah drive); klien memakai bit frame terakhir `cr.held` FIRE / USE (= bit perintah)
     untuk wantFire / bombUse; `CmdExtra.aim` untuk putar ulang. JANGAN kembalikan senjata remote ke sesudah world.step.
  Sesudah: ADS 90/90 frame saat Shift ditahan, 0 koreksi (BH; SY + `?netlag=55&netjitter=15&netloss=2`), 15/15 klik cepat → peluru (klien =
  host); tembakan teman dikonfirmasi host 30/30 (host strafe, lag compensation) & 23/23 (teman strafe) (pw/hit_online.js); regresi online
  lulus: tanam bom klien 0 koreksi (Apex), granat jatuh 0.01 u dari garis klien, sinkron senjata/amunisi/selongsong, bintang kill.
  Dijaga tests/clickInput.test.ts (kontrol negatif 8/8, skrip lokal negctl_click.py).
- Pagar berjeruji / berbaluster di SEMUA map (keputusan pengguna 2026-12-01: "peluru menembus celah tiang, berlaku semua map yang punya
  celah tiang atau pembatas"; menyimpang dari GDD §10.1 yang menaruh pagar Brick Hall di STATIC padat): `shared.railColliders(whole,
  parts)` = balok UTUH grup BARRIER (menahan karakter, granat, benda lepas — gerak & lompat pagar tidak berubah) + bagian yang TERLIHAT
  STATIC (peluru, garis pandang, kamera). Bagian = SATU sumber visual & collider: Brick Hall `BrickHallBuilder.railParts` (palang atas,
  palang bawah, baluster), Meridian `mvRailParts`, Lonceng langkan sungai `lcBalusParts` + `lcBalusHull` (baluster heksagonal), Apex
  `apRailParts` (D2), Boston jeruji besi `bosColShape` (pagar kaca Boston tetap padat). Pegangan tangga di semua map sudah batang miring
  tipis (= visual). Pola yang sama (BARRIER utuh + bagian STATIC) dipakai untuk furnitur/pilar yang dibentuk ulang di Boston, Meridian &
  Lonceng. Dijaga tests/rails.test.ts (sinar tegak lurus sepanjang tiap pagar: celah tembus, tiang kena, balok utuh BARRIER).
- Rapier: world.step() dijalankan sekali setelah membangun map sebelum raycast/validator; setelah teleport/respawn
  panggil world.propagateModifiedBodyPositionsToColliders().
- PCFSoftShadowMap deprecated sejak three r186 → HIGH memakai PCFShadowMap + shadow.radius.
- Kamera TPS: badan yang diikuti disembunyikan bila lengan spring arm < `XCFG.camera.hideBodyDist` 1.4 u (disetujui pengguna 2026-11-27;
  GDD §9 menyebut seluruh balok terlihat di TPS, tetapi jarak minimal spring arm 0.6 < jari-jari kapsul 0.8 → kamera berada DI DALAM
  badan saat mundur menempel dinding). `CameraRig.nearBody`; pemain sendiri = layer 1 dimatikan (C4 di punggung ikut disembunyikan),
  rekan yang ditonton = `char.setVisible(false)`. Angka spring arm GDD (0.25 / 0.3 / 0.6 / 8 u/s) tidak diubah. Lihat "Menonton rekan".
- Resolusi dinamis §2.3 sadar refresh layar (disetujui pengguna): ambang GDD 17.5/13 ms mengasumsikan layar 60 Hz (di 90 Hz game diam
  di 60–80 FPS dengan judder). Target = vsync × batas FPS; min/max/langkah/jeda 2 s tetap nilai GDD. Syarat NAIK diubah (disetujui pengguna
  2026-12-01, "jeda lebih panjang supaya tidak naik-turun terus"): waktu baik 4 s hanya dengan timer GPU valid, tanpa timer 10 s
  (`goodTimeBlind`), prediksi ≤ 0.9 × target (`budget`, dulu 1.0), backoff 30 → 240 s (dulu 15 → 120). Lihat "Kehalusan frame" &
  "Performa ULTRA, resolusi otomatis & diagnosa".
- Preset ULTRA di luar §15 (CFG.render.presets tetap verbatim): `presetOf()` di src/config/presets.ts; tipe `Preset` dilebarkan jadi interface.
- Lempar granat jauh `CFG.grenade.overSpeed` GDD 24 → 34 u/s (disetujui pengguna 2026-11-26; lihat "Lemparan & garis lintasan").
- Animasi reload realistis (disetujui pengguna 2026-12-02) MENGGANTIKAN pose reload GDD §9 (viewmodel turun 0.15 + roll 25°) & §3
  (ShoulderL.x = 90° − 50°·sin πp); nilai GDD-nya tetap di XCFG.viewmodel.reloadDrop/reloadRollDeg & XCFG.anim.reloadSwingDeg (tidak
  dipakai). Durasi reload, titik komit 80% & angka senjata TIDAK berubah. Lihat "Animasi reload realistis".
  Batas masak bot §11.8 2.0 → `XCFG.bots.grenadeCookMax` 2.8 s ikut menyesuaikan (rumus & konstanta lain GDD tetap).
- Tampilan karakter = desain pengguna (Karakter/*.png, HANYA acuan; tidak dimuat game): Biru = pasukan taktis, Merah = gerilyawan,
  masing-masing pria/wanita (balok R6, src/entities/CharacterArt.ts + perkakas charKit.ts), + karakter khusus Venny (dua kostum) =
  model realistis ber-skin (src/entities/venny/). Semua 100% prosedural (lihat "Fitur pasca-MVP").
  + 10 karakter OPERATOR (desain pengguna Karakter/<NAMA>.png, 2026-11-27): warna desain sama di kedua tim → identitas tim lewat BAN
  LENGAN warna tim di kedua lengan atas (keputusan pengguna; menyimpang dari "pakaian = warna tim"); bot tetap pakaian tim klasik.
- Multi-map (Brick Hall + Steel Yard + Boston + Meridian Vault + Candi Arunika + Lembah Lonceng + Apex Skyport, lihat "Multi-map & Steel Yard" & "Boston"): modul game membaca data map HANYA lewat `currentMap()`
  (src/world/maps/registry.ts; Physics lewat maps/current.ts agar tidak impor melingkar) — jangan impor data Brick Hall langsung.
  Steel Yard = layout ORISINAL (gaya "halaman kontainer gurun" hanya inspirasi, bukan replika map game lain); peti 2.8 u, bukan 3.0
  dari brief (3.0 jatuh di pita cover terlarang GDD §4.4 2.95–3.75; tumpukan 2 = 5.6).

## Cara kerja per fase
1. Baca bagian GDD yang disebut.
2. Tulis rencana singkat (file dibuat/diubah) dan tunggu persetujuan.
3. Implementasi.
4. Tambah/jalankan test + typecheck sampai hijau.
5. Jelaskan cara verifikasi manual di browser.
6. Jangan menyentuh modul di luar fase aktif.

## Fitur pasca-MVP (atas permintaan pengguna: "perbaiki kekurangan dibanding game FPS lain") — angka baru di XCFG
- GDD §1 menyebut minimap, killcam, mode Elimination, dukungan gamepad sebagai pasca-MVP opsional → kini diimplementasi:
  src/ui/Minimap.ts, src/game/Killcam.ts (rig "ghost" terpisah, rig asli tetap untuk simulasi), MatchManager (tdm/elim/practice),
  src/core/Bindings.ts + Input (rebind tombol, gamepad standar, navigasi menu).
- Tambahan lain (bukan dari GDD, angka di XCFG.melee/elim/practice/killcam/radar/nameplate/announce/pad/heartbeat/landKick):
  melee popor (F, 55 / belakang 100), assist (+50, 10 s), kredit kill untuk korban jatuh ≤ 5 s setelah ditembak, medali multi-kill/streak,
  nama di atas kepala, indikator granat, crosshair kustom (default = GDD), kecerahan, skala resolusi tetap, guncangan kamera,
  mode Latihan (dummy + target bergerak), setelan match (target kill/waktu/ronde), MVP & streak di layar hasil.
- Bug lama yang diperbaiki: fall damage §3.5 tidak pernah diterapkan (onFallDamage tak tersambung); optik senjata dunia pemain
  mengambang di kamera FPS (mesh optik dibuat setelah setLayer(1)); vektor tracer tembakan meleset tertimpa (tmp dipakai ulang).
- Garis bidik ADS (laporan pengguna: "red dot tidak tembus pandang"): kaca red dot/holo dulu balok opaque di geometri optik →
  kini mesh anak terpisah `OPTIC_GLASS_MATERIAL` (bening 0.14, tanpa depthWrite/bayangan) lewat `createOpticMesh()` (viewmodel,
  senjata dunia, killcam). Penyesuaian model §5.4 agar sumbu bidik bersih: gagang angkat QBZ/G36C = tiang terbelah + palang di atas
  garis bidik (dilepas bila optik terpasang), pipa gas AKM & menara sight depan M16A4 di bawah garis bidik besi.
  Dijaga tests/sightline.test.ts (raycast dari mata ADS untuk 10 AR × iron/red dot/holo).
  Killcam (laporan pengguna 2026-11-29: "scope bot di killcam hitam gelap, tidak tembus pandang"): bot memakai optik acak ≤ 4×; replay
  dari mata pembunuh dulu menaruh viewmodel ADS tanpa overlay lensa (CSS `#hud.replay` menyembunyikan .lens/.dot-ret) → kamera tepat di
  belakang badan optik pembesar yang opaque = balok hitam di tengah layar. Kini `Killcam.applyReplay` meniru ScopeSystem: progres ADS
  linier per waktu optik (`adsTimeOf`; rekaman hanya menyimpan ADS aktif/tidak), FOV zoom easeOutCubic ke `scope.fov`, optik ≥2× &
  progres > 0.6 = viewmodel disembunyikan + lensa HUD ber-reticle optik pembunuh (`Killcam.lensScope`), red dot/holo > 0.5 = titik
  (`dotScope`); Hud memakai keduanya selama replay. Terukur (browser, bot M416 4× / red dot membunuh dari 37 u di Lembah Lonceng):
  lensa ACOG + reticle tampil, FOV 75 → 20 (red dot → 60), 0 frame tidak konsisten, 0 error konsol. Skrip lokal: pw/kc_scope.js.
- Rasa gerak (laporan pengguna: "pergerakan karakter terlalu kaku"; disetujui mengubah nilai inti):
  - `CFG.player.moveSpeedScale` = 1.35 dipakai sebagai TEMPO T (src/entities/moveFeel.ts): kecepatan ×T, gravitasi KARAKTER
    −22·T² (≈ −40), lompat 7.8·T, akselerasi udara 12·T², airMinSpeedCap ×T. Akibatnya lintasan lompat/jatuh di RUANG identik
    dengan GDD (puncak 1.383, lewat pagar 1.2, mendarat di rak A/B, tinggi jatuh & fall damage sama), hanya waktunya ÷T
    (udara 0.71 → 0.53 s). Terverifikasi: test + manuver drop rak A di engine (titik mendarat T=1 vs T=1.35 beda 0.1 u).
    Gravitasi dunia (granat, buku, debris) tetap −22. Akselerasi darat 80/90 tetap (0→penuh 0.10 s). Test vector §16.1 diuji
    pada tabel dasar (scale 1). Ambang kecepatan drop bot ×T.
  - Lapisan visual (XCFG.feel, semua × pengaturan "Gerak kamera & senjata" = `shake`): kamera — ayunan kepala sinkron langkah,
    miring strafe 1.2°, FOV sprint +6°, pegas mendarat; viewmodel — inersia pegas (strafe/maju), ayun vertikal di udara, pegas
    mendarat, napas saat diam (sangat dikurangi saat ADS); rig — transisi pose halus, kaki menghadap arah gerak (dada dibalik),
    putar di tempat (kaki menyusul bila puntiran > 50°), hentakan pinggul saat mendarat, ayun lengan saat sprint.
  - Langkah kaki kini dari fase kontinu `PlayerController.stepPhase` (bilangan bulat = suara langkah = kamera terendah = kaki
    terbuka penuh); fase berhenti saat diam/di udara.
  - Panel debug (`) → "RASA GERAK": slider tempo/ayunan/miring/FOV sprint/inersia untuk uji langsung (tidak disimpan).
  - Tempo per map (laporan pengguna 2026-11-25: "di Steel Yard lari/jalan terasa lambat/berat, beda banget dengan Brick Hall"):
    terukur kecepatan (jalan 8.1 / sprint 11.48 u/s) & FPS identik, tapi di ruang terbuka pemandangan "mengalir" 27–33% lebih lambat
    pada kecepatan sama (raycast grid layar dari node nav: median 0.71 vs 0.98 rad/s; langit 22% layar, benda < 8 u 32% vs 43%).
    `XCFG.feel.mapTempo` { steelyard: 1.5 } = batas atas rentang uji GDD §3.4 → `moveFeel.mapTempo(id)` dipasang `Game.loadMap`
    (host & klien memuat map yang sama → prediksi cocok; reset panel debug = tempo map). SY kini jalan 9.0 / sprint 12.75 u/s;
    lintasan lompat di ruang tetap (tests/movement.test.ts). Langkah pasir dibuat renyah (bandpass 45 ms + 4 butir kerikil + ketuk
    130 Hz tipis; dulu desis 80 ms + dentum 95 Hz). Online terukur: tempo host = klien (1.5 / 1.35), posisi akhir 0.000 u.
- Tampilan karakter (permintaan pengguna, acuan Karakter/*.png):
  - Biru pria: helm 2 tingkat + rel, goggles oranye, balaclava, headset+mic, baju biru, rompi pelat + 3 kantong magasin + radio + granat,
    pelindung bahu/siku/lutut, sarung tangan (jari kulit), sabuk, celana & sepatu bot hitam, holster paha kanan, kantong kargo kiri.
  - Biru wanita (desain baru pengguna, Karakter/ROBLOX-WANITA-BLUE-TIM.png; `buildBlueFemale`, palet XCFG.rig.colors.blueF): baret marun
    miring + lencana perak (perisai hitam), rambut bob hitam (samping lebih panjang di depan, tepi cutout) + poni samping, wajah (alis,
    eyeliner bersayap, iris cokelat, bibir tersenyum, pipi merona), jaket loreng biru organik (bercak kurva halus) ritsleting V berlis marun
    + kerah ber-pin emas, harness hitam (tali bahu, tali dada bergesper, H di punggung), ujung jaket rajut navy, perut terbuka (pusar + tato
    kecil), kantong bahu (gelap kanan, krem kiri), manset rajut berlis marun, sarung tangan tanpa jari, sabuk taktis (gesper, 2 kantong,
    senter berpita marun, kantong belakang), celana pendek loreng berlis marun, tato mawar di paha (depan + sisi luar kanan), holster paha
    KIRI (tali dari sabuk, panel MOLLE, sarung pistol, 2 tali bergesper), sepatu bot tinggi bertali. Lengan FPS: loreng (tekstur bisa
    diulang `sleeveTexture`, UV lengan diskalakan `tileUV`) + manset navy; `setOutfit(team, variant)` (juga saat killcam).
  - Merah: topi patroli loreng + visor, kacamata aviator (cutout), bandana merah (segitiga cutout + simpul), tank top (pria loreng gelap,
    wanita abu + perut terbuka), sabuk peluru selempang bahu kanan, tato ular lengan kanan, balutan kain, sarung tangan tanpa jari,
    jins sobek, sepatu bot cokelat, holster. Pria: brewok + senyum; wanita: rambut merah-cokelat dikuncir, bibir.
  - Teknik: per (tim, varian) 1 atlas kanvas 1024² (80 px/unit, ±40 ms, disiapkan saat menu idle) + 1 geometri gabungan per bagian
    (balok tubuh + aksesoris) → 7 draw call per karakter (decal wajah lama dihapus). HITBOX tetap balok GDD persis, material
    `visible:false` (tidak digambar, Mesh.raycast tetap menguji); tampilan = mesh anak hitbox. alphaTest 0.5 untuk cutout.
  - Varian: bot campuran (`botVariant`), pemain pilih Pria/Wanita/Venny di Loadout (`settings.charVariant`, langsung berlaku). Lengan FPS
    mengikuti kostum tim (`Viewmodel.setOutfit`), killcam & balok mati (DeathFx) memakai geometri/atlas yang sama.
  - Terukur (TDM 15 s, Iris Xe): frame 11.1 ms (tak berubah), draw call rata-rata 103 / maks 117 (≤150), segitiga maks ±35k.
  - Karakter khusus "Venny" (permintaan pengguna 2026-11-25; acuan Karakter/ROBLOX-VENNY-BLUE-TIM (KHUSUS).png & ...-RED-TIM (KHUSUS).png;
    revisi pengguna: "jangan kotak-kotak, harus mirip gambar" → MODEL REALISTIS, satu-satunya karakter non-balok; palet
    XCFG.rig.colors.venny). Varian ke-3 'v' (`entities/variants.ts`: Variant, VARIANTS, isVariant, cleanVariant — modul daun tanpa
    three.js; semua data luar (settings, room, hello/loadout host, 'start', 'spawn', cadangan pindah host) lewat cleanVariant/isVariant,
    nilai asing → 'm'). Hanya dipilih pemain (Loadout: Pria · Wanita · Venny ★); `botVariant` tetap pria/wanita.
    - `entities/venny/` (100% prosedural, tanpa file model): `kit.ts` (SkinMesh: satu geometri ber-skin ≤ 4 tulang/verteks; ring
      superelips, loft, cap, strap = pita tebal sepanjang lintasan, rbox = RoundedBoxGeometry dengan region atlas per sisi, plainBox,
      ellipsoid, tube), `paint.ts` (tekstur kanvas: wajah planar resolusi tinggi 224×290 (alis tebal, mata almond cokelat tua bereyeliner
      + bulu mata, hidung, bibir merona tersenyum, pipi merona; Merah: plester silang), rambut per piksel (helai "tertarik" ke ikat kuncir
      di tengkuk, belahan kanan, sapuan poni ke kiri, kilau kebiruan; alpha = garis rambut `hairLimit(a)`), kuncir, kaus, lengan, kepalan
      sarung tangan tanpa jari, rok span (kup, ritsleting, belahan = potongan alpha; Merah sobek/kotor), kaki (lutut; Merah lecet), bot,
      rompi, perlengkapan), `rig.ts` (kerangka 20 tulang, templat per tim = geometri + atlas 1024² (±17k segitiga Biru / ±18.7k Merah,
      1 SkinnedMesh = 1 draw call), `VennyRig` per karakter).
    - Bentuk: tinggi ±4.9 (≤ hitbox 5.0), proporsi manusia ramping; kepala = grid bola 56×40 dipahat `headR` (wajah bulat, pipi penuh,
      rahang lembut, hidung, bibir, dagu, rongga mata) dengan UV planar untuk wajah & UV bola untuk sisanya (normal dari grid penuh →
      tanpa jahitan); cangkang rambut + kuncir rendah (pangkal ikut kepala, ujung ikut dada) + helai lepas; badan loft superelips; lengan
      (kubah bahu, siku) + lengan kaus + kepalan rbox + ibu jari; kaki loft (betis, lutut); rok = satu loft melingkupi dua paha, bobot
      kulit per sisi (pinggul di atas → paha kiri/kanan di bawah, tengah = rata-rata) → mengikuti langkah; bot (batang berbibir, kaki,
      sol, tali gesper); rompi pelat (miring 0.06, melengkung), cummerbund, tali bahu bertepi warna tim, papan nama "VENNY", 3 kantong,
      granat; sabuk + kantong; holster paha kanan (ikut bobot rok); Biru headset + boom mic; Merah bandana (lingkar + segitiga + simpul),
      sabuk peluru selempang + peluru kuningan 3D, perban, earpiece + kabel, pisau bersarung, tabung asap.
    - Pose (BlockyCharacter.update → `VennyRig.pose(R6Pose)` tanpa alokasi): hitbox & rig R6 GDD tetap menghitung segalanya; Venny
      membaca sudut sendi R6: pinggul (tinggi + hentakan mendarat, yaw kaki), tulang belakang/dada (condong, puntir), leher/kepala
      (pitch; membidik → kepala menunduk & miring ke popor), kaki (ayunan R6 + tekuk lutut saat kaki di belakang/di udara; jongkok =
      berlutut). Senapan: weaponMount R6 dipindah ke `gunPivot` di bahu kanan (anak tulang dada), pitch = sudut bahu R6 − 90° (bidik /
      low-ready / ayun lari / angkat popor otomatis ikut), senjata dunia diskalakan 0.8 (`VENNY_GUN_SCALE`; muzzleWorld & tracer ikut),
      kedua tangan IK dua tulang ke gagang & handguard (posisi dari bounding box senjata; bullpup dikenali), reload → tangan kiri ke
      magazen. Pisau/granat/kosong: weaponMount di tangan kanan, lengan FK dari bahu R6 + siku menekuk.
    - Mati (DeathFx): Venny TIDAK pecah balok (untuk manusia realistis = mutilasi) — `VennyRig` mayat per entitas (pool) membekukan pose
      terakhir lalu lunglai (berlutut, membungkuk, lengan jatuh ±0.55 s) di atas satu body Rapier yang rebah pelan searah dorongan,
      menyusut & hilang dengan waktu yang sama; ikut dorongan ledakan.
    - Kilat kena tembak / denyut perlindungan spawn: emissive satu material. Pratinjau Loadout, killcam (ghost), lengan FPS (Viewmodel:
      balok lengan/kepalan dibulatkan RoundedBox, warna kulit/sarung tangan/perban Venny) memakai jalur yang sama.
    - Wajah (revisi pengguna "masih kurang mirip dari sisi muka", dibandingkan berdampingan dengan foto acuan): bentuk `headR` (pipi
      bulat di tulang pipi, rahang ramping ke dagu lembut, hidung mancung membulat + cuping, bibir, dagu); tekstur wajah: volume
      (tepi/rahang gelap, dahi/tulang pipi/batang hidung/dagu terang), alis cokelat tua tebal menipis ke ujung + helai, mata almond
      besar (iris cokelat tua lebar + kilau, garis bulu mata lembut bersayap pendek, lipatan kelopak, sudut dalam), hidung (bayang samping,
      kilau ujung, lubang hidung), bibir merah muda penuh tersenyum; garis rambut = lengkung berpuncak di belahan (`hairLimit`), tepi
      rambut di dahi DILUKIS di tekstur wajah (resolusi tinggi, helai memancar dari belahan, tepi lembut) dan cangkang rambut berhenti
      `HAIR_INSET` di atasnya; helai rambut = meridian antara belahan & tengkuk, kilau kebiruan; volume rambut naik halus dari garis rambut
      dan mengembang di samping; leher lebih tebal.
    - Pratinjau Loadout (CharPreview): pantulan ruang studio kini HANYA di material senjata pratinjau (`gunMat`) — three r186 menerapkan
      `scene.environment` juga ke material Lambert (warna × cahaya studio) sehingga SEMUA karakter tampak pucat/putih; zoom ke wajah
      (gulir / klik dua kali; kamera 17.5 u → 4.2 u, halus).
    - Perbaikan ikut: CharPreview dt dijepit ≥ 0 (stempel rAF bisa < performance.now() saat start → damp meledak di frame pertama).
    - Hitbox tetap balok GDD (adil, sama dengan karakter lain); karena tubuh Venny lebih ramping, sebagian hitbox (terutama kotak lengan
      R6 di samping badan) berada di luar tubuh yang terlihat.
    - Terukur (Iris Xe, TDM 10 karakter): frame 11.1 ms / p95 11.5 tanpa maupun dengan 10 Venny (kasus terberat), draw call maks 129 → 64,
      segitiga maks 159k → 315k (10 Venny; 1–2 Venny ≈ 176–193k). Browser: pratinjau Loadout, BH & SY, berlutut, pisau, lengan FPS,
      mati lunglai, online (teman pilih Venny → host melihat Venny), 0 error konsol.
- Aturan Eliminasi: skor tim = ronde dimenangkan (kill tidak menambah skor tim); ronde 2:00, waktu habis → jumlah hidup, lalu total HP.
- Slot senjata + pisau + buang/ambil senjata (permintaan pengguna, disetujui; angka di XCFG.knife / XCFG.drop):
  - Tombol (kini, lihat "Ekspansi senjata"): 1 senjata utama · 2 pistol · 3 pisau · 4 granat K-400 · 5 flashbang · Q senjata sebelumnya
    · scroll siklus · G buang senjata utama · E ambil/tukar. Menyimpang dari GDD: granat G/4 (§8) → 4 (dulu 3); tukar bahu Q (§9) → X. Waktu angkat GDD tetap (senapan 0.55 s, granat 0.35 s, setelah
    lempar 0.40 s); pisau 0.30 s. Ganti senjata membatalkan reload sebelum komit (§5.1); tetap terkunci selama memasak granat.
  - Logika murni src/combat/Slots.ts (quickSwitchTarget/cycleTarget/returnSlot/heldOf/canPickUp). WeaponSystem.slot 'ar'|'knife'|'grenade'
    + prevSlot + hasPrimary + equipTotal; granat kembali ke slot sebelumnya (GrenadeInput.toSlot). Setelan tombol bermigrasi
    (Settings.bindsVer, Bindings.migrateBinds v1→v2: hanya tombol yang masih default lama dipindah). Gamepad: Y sebelumnya, D-pad ↓ pisau,
    X = ambil saat dekat senjata tim (menggantikan reload saat itu); buang senjata tidak dipetakan di gamepad.
  - Pisau: Melee.ts jenis 'butt' (F, popor) | 'slash' (45 / belakang 90, 0.45 s) | 'stab' (70 / belakang 100, 1.0 s); jangkauan/kerucut/aturan
    belakang = XCFG.melee. Lari ×1.10 lewat MoveIntent.speedMult (lintasan lompat ±10% lebih jauh; dicek: tidak membuka area baru — celah
    terdekat landing tangga ↔ jembatan 7 u, keduanya sudah tersambung). Killfeed "Pisau", medali "BLADE MASTER". Bot tidak memakai pisau.
  - Tampilan (revisi atas laporan pengguna "pisau jelek, animasi kurang dramatis"): model pisau = profil asli diekstrusi
    (ExtrudeGeometry: bilah clip-point berperut + bevel tajam berkilat, alur bilah, punggung bergerigi, pelindung, gagang karet beralur
    jari, pommel; non-indexed + vertex color, 1 draw call). FPS: kepalan menggenggam gagang (punggung tangan, 4 jari melingkar, jempol),
    posisi tangan + yaw/pitch/roll bilah di-keyframe (src/entities/knifeAnim.ts) agar selalu di layar; lengan bawah direntang tiap frame
    dari pergelangan ke bahu di luar layar. Tebasan: ancang-ancang → sapuan diagonal yang berpuncak di titik kena → ayunan lanjut,
    bergantian kanan→kiri / balik (Entity.slashAlt, reset setelah 1 s). Tusukan: tarik → sodok eksplosif → tahan. Efek: jejak kilatan
    bilah (pita aditif RGBA, sampel ujung/tengah bilah), hentakan kamera berpegas (CameraRig.punch: yaw/pitch/roll + FOV) tepat sebelum
    titik kena + getar ekstra saat kena. TPS: pisau ×1.4, keyframe bahu/dada/pergelangan/pinggul (badan memuntir, condong saat menusuk).
    Rig TPS `setGun` + `setHeld` (mesh pisau & granat dibuat di konstruktor agar ikut setLayer); killcam merekam FHELD/FKNIFE
    (kode −1 / tebas 0..1 / tusuk 2..3 / tebas balik 4..5). Angka tampilan di XCFG.knife (vmScale, tpsScale, trail, punch).
    HUD: bar slot 1/2/3 (tombol mengikuti binds), panel pisau tanpa amunisi, prompt "[E] Ambil/Tukar …", pesan singkat (Hud.toast).
  - Buang/ambil: src/combat/WeaponDrops.ts — Rapier dynamic + CCD, grup DEBRIS (tidak menahan peluru/karakter), keadaan senjata ikut
    (jenis, optik, isi, cadangan, mode). Hanya tim sendiri (`canPickUp`); tukar = senjata sekarang ikut dibuang. Respawn kembali ke loadout
    pilihan (pendingLoadout diisi saat buang/ambil pertama). Maks 6, hilang 60 s, dibersihkan tiap ronde / keluar ke menu.
- Flashbang (permintaan pengguna 2026-11-25; bukan GDD; angka di XCFG.flash): tombol 5 (dulu 4; gamepad: RB dua kali cepat ≤ 0.35 s; RB sekali
  = K-400), 1 per nyawa, lempar/masak/fisika sama dengan K-400 (CFG.grenade), sumbu 1.6 s, TANPA damage. Membutakan SEMUA yang melihat
  titik ledak — termasuk rekan & pelempar (keputusan pengguna; padahal friendly fire K-400 OFF; sejak 2026-11-26 pelempar × 0.5 =
  `XCFG.flash.ownerMult` lewat `ownerFlash()`, kecuali meledak di tangan — event 'flash:explode'.inHand / pesan 'flashbang'.h). Logika murni `combat/Flash.ts`:
  kekuatan s = arah (cos ≥ 0.75 penuh → membelakangi 0.15 pantulan) × jarak (penuh ≤ 8 u → 0 di 45 u), 0 bila LOS terhalang;
  s ≥ 0.5 → putih total 1.5–3 s + pulih (1 − u)^1.5 1.5–2 s = total 3–5 s (angka pengguna); 0.08–0.5 → silau sebagian; telinga
  berdenging 3 s × s. `GrenadeManager` menangani 2 jenis (Slot 'flash', `Entity.flashes/nadeKind/blindX/blindAt/flashedBy/flashS`,
  `isThrowable`, slot bar & panel HUD, viewmodel & rig TPS mengganti geometri `flashbangModel()`, killcam HELD + 'flash' di akhir).
  Layar pemain: `Hud.flash` (div putih di bawah widget HUD + "bayangan" = salinan kanvas WebGL setengah resolusi tepat setelah render,
  `Hud.snapFlash` dari `Game.render`). Online: host `flashBang` (entitas lain dari yaw/pitch + LOS) → event 'flashbang' → tiap klien
  `flashFx` menghitung silau layarnya sendiri dari KAMERA; protokol I.SLOT_FLASH, NadeState.kind, OwnState.flashes; cadangan pindah
  host `SaveEnt.flashes` (host lama → 1). Bot (`TacticalBot`): buta → perceive tidak melihat apa pun (≥ 0.9 putih; selama pulih jarak
  pandang × (1 − putih)) + kaget + EVADE menjauhi titik ledak selama putih total; sadar flash (lihat / dengar pantulan) & memalingkan
  muka (kekuatan × 0.25) dengan peluang Mudah/Normal/Sulit 0.1/0.35/0.65; pelempar selalu memalingkan muka; memakai flash sebelum
  maju (wantGrenade: flash dulu dengan peluang 0.3/0.5/0.7, sasaran 6–34 u (dulu 26), tidak ada rekan ≤ 10 u dari titik ledak, dimasak agar
  meledak di udara dekat sasaran). Assist flash (+50, popup "Flash Assist"): korban dibutakan (s ≥ 0.3) musuhnya ≤ 3 s sebelum mati / masih
  silau. VFX `Vfx.flashBurst`, suara `R.flashBang`, radar titik putih tanpa lingkaran ledak, tanpa ikon bahaya HUD. Terukur (browser):
  lempar ke depan → putih total 2.2 s, jernih 4.0 s; bot musuh & setim di depan flash: putih 3 s, EVADE, tidak melihat 1.5 s
  kemudian; 60 s TDM: bot melempar 1 flash + 3 K-400; online: flash di depan kamera teman → putih penuh di klien, lemparan teman
  (tombol 4 lewat jaringan) tersinkron (model, stok), putih 2.9 s / jernih 4.9 s; 0 error. Flash terhalang tembok tidak membutakan.
- Lemparan & garis lintasan (laporan pengguna 2026-11-26: "lempar K-400/flashbang terlalu dekat, seperti kurang tenaga, kadang kita
  masih kena efeknya"; disetujui 34 u/s + garis lintasan + pelempar flash × 0.5):
  - Akar masalah (terukur, Rapier, lantai datar, mata 4.4): di 24 u/s granat jatuh ±½ jarak crosshair (bidik lantai 20 u → 12.6 u, 30 u →
    14.3 u), maks ±26 u (≈ 9.5 m); flash meledak di 24–28 u = di dalam jarak buta total pelempar yang masih menatap (< 26.5 u); tempo
    gerak ×1.35 (SY ×1.5) membuat lemparan relatif lemah (GDD: lempar 2.8× sprint, jadi 2.1×). Kini `overSpeed` 34: lurus ±28 u, bidik
    lantai 20 u → ±16.5 u, maks ±47 u; flash meledak ±38–42 u → pelempar yang menatap hanya silau sebagian. Gelinding tetap 11 u/s.
  - `combat/throwArc.ts`: `throwLaunch` (titik lepas & kecepatan awal — SATU rumus untuk `GrenadeManager.throw` lewat `launchOf` DAN
    garis), `nadeStep` (identik body Rapier: gravitasi 4 sub-langkah (`numSolverIterations` bawaan) lalu redaman sekali di akhir langkah —
    BUKAN Euler satu langkah; selisih ±0.2 u / 1.5 s), `traceThrow` (sapuan bola jari-jari granat per tali busur 4 langkah terhadap
    STATIC + PROP + BARRIER, kapsul karakter diabaikan; TOI sapuan Rapier konservatif ±0.05 u pada lintasan miring → dimajukan ke bidang
    sentuh; akhir 'hit' (titik & normal) / 'fuse' (meledak di udara di langkah ⌈sisa/dt⌉ − 1)).
  - Tampilan `vfx/ThrowArcView.ts` (Game.updateThrowArc, hanya pemain lokal saat READY = lempar jauh / COOKING = jenis yang dimasak,
    sisa sumbu ikut; titik lepas dari posisi render): titik InstancedMesh berukuran layar ±tetap (jari-jari dotAng × jarak) + cincin di
    titik jatuh pertama searah normal / oktahedron bila meledak di udara; lapis "tembus" tanpa uji kedalaman opacity × 0.35 (tertutup
    badan sendiri di TPS / peti saat lambung); warna K-400 0xffb35c / flash 0xd2ebff; varian shader dikompilasi di warmup
    (`prepareWarm`). Setelan `nadeArc` (Pengaturan → HUD, bawaan ON). Angka di XCFG.throwArc.
  - Bot: rumus balistik §11.8 membaca overSpeed (otomatis). Batas masak 2.0 → `grenadeCookMax` 2.8: di 34 u/s granat tiba cepat &
    menggelinding melewati sasaran (terukur 3 map, 8–24 u, 220 pasang: kena 77–81% → 40–60%, damage rata 62–72 → 37–55); 2.8 = meledak
    ±0.4 s setelah tiba (maksud GDD) → kena 91–98%, damage rata 71–82. Sasaran K-400 8–24 → 8–32 u, flash 6–26 → 6–34 u.
    Termasuk kapsul pelempar (granat memantul balik): lemparan dekat 8–14 u self-damage ≥ 100 24–28% (lama) → 15–21% (baru), bunuh
    musuh 21–29% → 58–67%. Bot bunuh diri granat = masalah LAMA (GDD: sasaran min 8 u < radius ledak 12 u) — tidak diubah.
  - Terukur (browser, Latihan): lintasan body = garis (galat 0.000 u per langkah) di SY/BH/Boston, titik pantul sungguhan 0.05–0.43 u dari
    prediksi (beda > 1 u hanya bila menabrak dummy — karakter sengaja diabaikan); flash pelempar 0.645 → 0.323 (silau sebagian), meledak di
    tangan penuh; online: garis tampil di klien, granat yang diluncurkan host jatuh 0.01–0.03 u dari prediksi klien, flash klien ke diri
    × 0.5; hitung garis median 0.1 ms / p95 0.2 ms per frame, frame MEDIUM Boston 11.1 ms (p95 11.3) sama dengan pegang senapan, draw +2;
    TDM bot 60 s: BH 24 / SY 29 / Boston 25 kill, bot melempar 2–3 K-400 + 2–10 flash, 0 macet, 0 error.
  - Catatan: dari setengah map sendiri granat kini bisa (lambung tepat + menggelinding) sampai ke slot spawn BAWAH Brick Hall lewat
    pintu (8 slot, dulu 2; ±2% lemparan kipas) & sudut spawn Steel Yard dari dekat garis tengah (4 slot, dulu 0; 0.5%); Boston 0
    (ruang spawn tertutup). Perlindungan spawn 2 s tetap. Belum dimitigasi (keputusan pengguna).
- Grafik realistis (permintaan pengguna: "lebih realistis, detail, pencahayaan lebih real" — gaya blocky GDD tetap; nilai di XCFG.gfx):
  - Semua preset: tone mapping ACES + eksposur (Engine), kabut FogExp2 tipis, cahaya "dipanggang" saat loading (src/world/LightBake.ts:
    grid okupansi 0.5 u → AO per verteks; medan cahaya langit dari skylight & jendela + pantul hangat dari bercak matahari, jarak
    geodesik 26-tetangga di grid 1 u; ±120–340 ms). Shader map (`bakedMaterial`) hanya memodulasi cahaya TIDAK langsung → matahari &
    bayangan tetap dinamis. Muka balok besar dipecah ≤ 2 u (MeshBuckets.maxCell) agar gradasi halus; lantai ubin juga dipecah.
  - MEDIUM+: material PBR (MeshStandard, kekasaran per permukaan), normal map prosedural (src/world/SurfaceMaps.ts: stud timbul, inlet,
    plester, nat ubin, punggung buku, kain), logam dekorasi (metalM: kuningan/besi/baja/tembaga/emas), peta lingkungan ditangkap dari
    aula sendiri (CubeCamera → PMREM, Game.captureEnvironment) untuk pantulan, berkas cahaya skylight (shader pudar di ujung/tepi) +
    debu melayang (Points), probe cahaya karakter (BlockyCharacter.setProbe dari medan bake), senjata PBR setengah logam.
  - HIGH+: pasca-proses (src/core/PostFX.ts): bloom ¼ resolusi + OutputPass + grading (vignette, saturasi, kontras, hangat) + FXAA
    (MSAA HDR terlalu mahal di iGPU: 27 → 54 ms); lampu kilat moncong juga untuk tembakan FPS (Vfx.flashLight). ULTRA (preset baru,
    XCFG.gfx.ultra, config/presets.ts): MSAA 4× + GTAO (SSAO) + bayangan 4096 — untuk GPU kuat.
  - Saklar Pengaturan → Grafik: gfxReflect, gfxFog, gfxDust, gfxBloom, gfxSsao (berlaku bila preset mendukung). Kepulan debu benturan
    peluru (Vfx.puff, 1 draw call). Plint kayu di kaki dinding luar lantai 2 & dinding arsip.
  - Terukur (Iris Xe, TDM): MEDIUM 11.2 ms (p95 13.3), draw call 109 / maks 121, segitiga maks ±155k (< 200k GDD);
    HIGH 22 ms resolusi penuh → ±16 ms dengan resolusi dinamis 0.7; ULTRA ±90 ms (bukan untuk iGPU).
- Crosshair kustom (spesifikasi pengguna dari "Google AI mode"; default tetap GDD §13 = Klasik, Dinamis, 8×2 px putih, outline 1 px):
  - src/ui/Crosshair.ts: 5 bentuk (Klasik, Klasik + titik, Titik, Lingkaran, T), 3 perilaku (Statis / Dinamis = gap & jari-jari ikut
    spread senjata §7 + mekar visual tiap tembakan pemain / Hybrid = garis dalam & titik tetap, garis luar & lingkaran mengembang),
    `xhGeometry` murni (diuji), `XH_PRESETS` (6 contoh), kelas `Crosshair` (apply / setSpread(px) / kick / update) dipakai HUD & pratinjau.
  - Setelan (localStorage settings): xhShape, xhMode, xhColor (#rrggbb bebas) + xhAlpha, xhLen/Thick/Gap, xhDotSize/Alpha,
    xhCircleR/Thick, xhOutline + Thick + Alpha, xhDynMult. Setelan lama dimigrasi (xhDot → Klasik + titik, xhLen 0 → Titik, xhDynamic false → Statis).
  - Pengaturan → Crosshair: pratinjau langsung skala piksel asli (latar gelap | terang), simulasi Diam/Jalan/Lompat (spread hipfire GDD)
    + Tembak ×6, preset, warna cepat (Cyan/Hijau neon/Kuning/Putih/Merah/Magenta) + pemilih warna; baris yang tidak relevan disembunyikan.
  - Mekar tembakan = visual saja (akurasi peluru tetap GDD): XCFG.hud.xhFireKick/Max/Recover, jarak garis luar Hybrid xhSplitGap.
- Pindah aplikasi / kunci mouse ulang (laporan pengguna: "kursor kebawa masuk ke game", "senjata menembak terus" setelah alt-tab):
  - Lanjut dari pause / mulai match: game baru berjalan setelah mouse BENAR-BENAR terkunci (Input.requestLock menunggu
    pointerLockElement ≤ XCFG.input.lockWaitMs); bila Chrome menolak → tetap pause + layar "Klik di mana saja untuk lanjut main".
    Klik area gelap menu pause = lanjut. Kunci yang datang terlambat saat layar itu tampil → lanjut otomatis.
  - Setelah terkunci: gerak mouse diabaikan XCFG.input.lockSettleMs (sisa gerak kursor dari aplikasi lain), lonjakan > spikePx dibuang,
    klik dalam fireGuardMs diabaikan (klik yang mengembalikan ke game tidak jadi tembakan); state tombol dibersihkan saat lock/blur/focus.
  - window blur → selalu pause (juga mode controller). Controller: hanya pemetaan 'standard', mode aktif hanya lewat tekan tombol
    (bukan stik/derau sumbu), mati saat blur; RT/LT harus dilepas (< padRearm) dulu setelah fokus/lanjut sebelum bisa menembak.
  - Tombol yang masih ditahan saat kembali (keydown repeat) ditandai ditahan. Dijaga tests/input.test.ts (DOM tiruan EventTarget).
- Brick Hall v2 (permintaan pengguna: "map kurang", disetujui 7 ide + spawn 2 lantai). Ukuran, lantai 0/10, tangga 35°, rak §4 tetap:
  - Kantong: arsip di bawah balkon (X ±22…30, lemari zig-zag lantai–plafon, pintu ke aula di Z ±13.5 dan Z 0 (C_ARC ↔ C_F_SIDE));
    pelat lantai 2 kini slab (BALC_SLAB/BASE_SLAB, Y 9.4…10) + isian markas bawah; rak tinggi 2 lantai ('stack', Y 0…16): SPINE tengah
    Z ±13…31 + satu per kuadran (X ±15.6…17); lemari katalog rotunda (ROT_CAB) memotong sumbu panjang jembatan; dinding depan markas
    (BASEWALL, |Z| 35…35.4) dengan pintu X ±6…10 + jendela intip (sill 1.2, atas 5.6).
  - Spawn: `SPAWN_SLOTS[team].upper|ground` (5 slot/lantai); `SpawnSystem.pickSlot` memilih lantai acak 50/50, lalu slot terjauh dari
    musuh ber-LOS; fallback ke lantai lain bila penuh. Ruang spawn bawah (|Z| 43…50) → pintu GDOOR ke aula & lorong ke arsip.
  - Identitas: gaya 'teampanel' (warna menurut tanda Z), karpet biru (S) / merah (N) / emas (rotunda), dekorasi di src/world/Decor.ts
    (spanduk, lambang dinding ujung, bingkai + lambang dinding markas, galeri rak buku dinding atas, balok atap, 3 lampu gantung,
    menara jam (collider) + muka jam kanvas, ikon puncak rak, lentera tim, lampu arsip/spawn bawah; 1 PointLight rotunda bila
    shadowMap > 0, tanpa bayangan). Dekorasi = balok vertex-color di bucket map (tanpa draw call tambahan) kecuali muka jam.
  - Nama area: `zoneName(x,y,z)` di MapData → label di bawah radar (Minimap). Landmark kuadran: SW Bola Dunia, SE Teleskop, NW Ksatria, NE Jam Pasir.
  - Nav: 192 node (GSPAWN/GDOOR/GEXIT, rantai ARC1…6, F_SOUTH; F_VOID dihapus); jalur bot 'archive' ditambah →
    XCFG.bots.lanes = bridge .30 / west .15 / east .15 / floor .20 / archive .20 (GDD: .35/.20/.20/.25 — disetujui sebagai bagian rework map).
  - Terukur (TDM, bot Normal, node v1 yang sama): visibilitas rata-rata 43.7% → 22.7%, pasangan terlihat > 40 u 39% → 26.7%,
    kill/menit 37 → 20, median jarak kill 53 → 24 u, spawn→kontak median 2.4 → 2.8 s; bot keluar spawn bawah (3 sekaligus) 2–5 s, 0 bot macet.
  - Ide 7 (map kedua) = Steel Yard — lihat "Multi-map & Steel Yard".
- Kehalusan frame (laporan pengguna: "FPS 60–80 tapi rasanya tidak seperti 60–80"):
  - Akar masalah (terukur, layar laptop 90 Hz): preset HIGH butuh GPU ±11 ms = batas vsync 11.1 ms → ±28% frame tampil 2 vsync
    (22.2 ms) berselang-seling (judder); FPS rata-rata 70 tapi terasa patah. Resolusi dinamis GDD §2.3 (17.5/13 ms) dirancang untuk 60 Hz
    → di zona 60–80 FPS tidak pernah turun. MEDIUM: GPU ±6 ms → 90 FPS, ≥ 99% tepat waktu.
  - Resolusi dinamis sadar refresh (disetujui pengguna; `DynResController` murni + `DynamicResolution`, angka XCFG.pacing): target = vsync
    (FramePacing; sejak 2026-12-01 taksiran LENGKET tahan GPU-bound, lihat "Performa ULTRA, resolusi otomatis & diagnosa") × batas FPS. Turun 0.1 bila > 5% frame (±1 s) telat ≥ 1 vsync DAN GPU p90 > 50% target
    (telat karena CPU tidak diobati resolusi), atau GPU p90 > 95% target. Naik bila ≤ 1% telat selama 4 s (tanpa timer GPU valid 10 s) DAN
    prediksi CPU p50 + GPU p90 × (piksel berikut / piksel kini) ≤ 0.9 × target — di Chrome JS lalu GPU praktis berurutan per vsync (terukur HIGH: CPU 4–5 + GPU 7–8.5 ms).
    Naik yang gagal (turun lagi ≤ 6 s) memblok level itu 30 → 60 → … 240 s (reset setelah level baru bertahan 60 s; dulu 15/120/30). Tanpa timer GPU:
    turun karena frame telat, naik dengan mencoba + backoff. GpuTimer.need('dynres'|'stats') — query hanya bila dipakai.
  - Batas FPS (Pengaturan → Grafik, `settings.fpsCap` 1/2/3 = ikut layar / ½ / ⅓ refresh; label menampilkan angka FPS dari refresh
    terdeteksi): GameLoop melewati tick vsync (`capSkips`: jalan bila ≥ (div − 0.5) vsync sejak frame terakhir) → setiap frame tampil sama
    lama (60 di layar 90 Hz pasti berselang-seling, jadi tidak ditawarkan). Terukur HIGH + batas ½: 44.2 FPS, 97% tepat waktu.
  - Catatan pengukuran: GPU laptop bisa melambat/berfluktuasi (aplikasi lain, panas, baterai) — MEDIUM sempat terbaca GPU p50 7.4 / p90 12.5 ms
    padahal awal sesi 5.6 ms; resolusi dinamis menyesuaikan, jadi bandingkan angka hanya dalam satu sesi ukur.
  - Diperbaiki: pra-kompilasi shader `Engine.warmup()` (dipanggil di akhir applyVisual; scene dunia + viewmodel, pool tersembunyi, material
    debris yang meshnya dibuat belakangan; HIGH dikompilasi untuk target HDR pasca-proses) → tidak ada frame macet ±40 ms saat granat/kematian
    pertama. Interpolasi benda fisika 60 Hz ke frame render (`core/BodyLerp.ts`: granat, senjata dibuang, buku, balok tubuh; pose disimpan
    setelah world.step → `postStep()`/`fixedUpdate`, diterapkan per frame dengan alpha). Material viewmodel terpisah (`VM_WEAPON_MATERIAL`,
    `VM_OPTIC_GLASS_MATERIAL`, `createOpticMesh(id, true)`) + `customDepthMaterial` buku → three.js tidak menghitung ulang program shader tiap
    frame (getProgram ±0.9 → 0.06 MB/s). Listener audio ≤ 30 Hz, hanya saat kamera berubah & konteks running (XCFG.audio.listener).
    NavGraph.nearest tanpa Math.hypot (jarak kuadrat, urutan identik).
  - Overlay F3: refresh layar (`core/FramePacing.ts`, median frame tepat waktu), % tepat waktu, 1% low, GPU ms (`core/GpuTimer.ts`,
    EXT_disjoint_timer_query_webgl2, aktif hanya saat overlay terbuka), CPU ms, grafik interval frame (hijau/kuning/merah).

- Optimasi render IDENTIK PIKSEL (permintaan pengguna 2026-11-30: "grafik yang sudah bagus dibuat lebih efisien tanpa mengurangi
  sedikit pun kualitas tampilan" — HIGH di laptop sendiri 60–70 FPS ingin 90 stabil, laptop teman RTX 5060 ULTRA "cuma" 90–100;
  syarat pengguna: 0 piksel berbeda, langkah yang tidak bisa dibuat identik DIBUANG). Profil awal HIGH 1717×965 (Iris Xe): GPU ±9.5 ms
  (scene dunia ±3.5–5 dengan overdraw 1.6–2.8× per piksel, bayangan 1.8–2.8, FXAA 1.1–1.25, OutputPass 0.7, grading 0.46, bloom 0.4)
  + CPU ±3 ms — di Chrome CPU lalu GPU berurutan per vsync, jadi 90 Hz butuh CPU + GPU ≤ 11.1 ms.
  - `core/ShadowCache.ts` (dipasang di `renderer.shadowMap.render`): isi `ctx.map.group` digambar SEKALI ke peta bayangan lalu
    kedalamannya disalin ke target cache; tiap frame hanya petak (32 texel) yang frame sebelumnya ditimpa benda bergerak dikembalikan
    (blit kedalaman = salinan mentah) lalu benda di luar grup map digambar tanpa clear. Peta = kedalaman MINIMUM semua fragmen (uji ≤,
    tanpa blending) → urutan tak berpengaruh → isi identik. Pelempar dinamis yang bayangannya mustahil terlihat dilewati: bola disapu
    searah cahaya sampai di bawah penerima terendah map, diperlebar radius PCF + normalBias + 0.5 u, diuji terhadap frustum kamera
    yang sedang dirender. Render kedua scene yang sama dalam satu frame (pass normal GTAO ULTRA) tidak memperbarui peta lagi (three
    asli menggambarnya ulang — ULTRA dulu 2× per frame). Pasang ulang saat konteks WebGL pulih (three membuat WebGLShadowMap baru).
  - `core/DepthPrepass.ts`: tiap mesh opaque grup map (Standard/Lambert/Phong/Basic, tanpa transparan/alphaTest/onBeforeRender/
    renderOrder) mendapat PROKSI kedalaman (renderOrder −1e5, colorWrite false) bermaterial KLON yang memakai PROGRAM SHADER YANG SAMA
    (onBeforeCompile & kunci cache sama) → kedalaman identik bit per bit di GPU mana pun; klon keluar di baris pertama main() lewat
    uniform `uZPre` (asli false, klon true — WAJIB ada di uniform tiap material: program dipakai bersama, nilai uniform per program).
    Pass warna tetap urutan & keadaan asli (uji ≤): hanya fragmen terdepan lolos early-z → tiap piksel dunia dihitung sekali; fragmen
    berkedalaman persis sama tetap "yang terakhir digambar menang" seperti tanpa prepass. Hanya preset PBR (LOW: shader Lambert murah →
    prepass rugi, terukur 1.24 → 1.41 ms). Proksi ikut visibilitas/layer mesh asli tiap frame, disembunyikan selama pass normal GTAO.
    Material yang dipakai ulang antar-muat tidak dibungkus dua kali (WeakMap; suntikan ganda = shader gagal kompilasi).
  - `core/PostFX.ts`: grading digabung ke pass sebelumnya (HIGH: FXAA, ULTRA: OutputPass versi GLSL ES 3.00) dengan penyimpanan
    target HalfFloat ditiru (`swF16` = packHalf2x16). Pembulatan = urusan perangkat keras → `selfTest()` (Engine.verifyPost, sekali saat
    memuat map) menjalankan ekor terpisah & gabungan dari buffer yang SAMA ke kanvas (diisi warna penanda dulu: shader gagal kompilasi
    pasti terdeteksi) → gabungan dipakai HANYA bila identik di perangkat itu (Iris Xe: lolos HIGH & ULTRA). Uji negatif: saturasi
    digeser 0.2% → 54–67 ribu byte beda → ditolak.
  - DICOBA & DIBUANG (tidak identik): urut segitiga depan→belakang per arah kamera (hemat 0.1–1.4 ms, tapi 47–846 byte beda di titik
    z-fighting); format HDR lebih kecil R11G11B10 / SSAO setengah resolusi / upscaler (mengubah gambar — tidak dikerjakan).
  - ATURAN untuk pekerjaan berikutnya: (1) semua yang ada di `ctx.map.group` dianggap STATIS untuk bayangan & prepass — benda map yang
    bergerak/berganti visibilitas & melempar bayangan harus di luar grup map, atau panggil `engine.shadowCache.invalidate()`; mesh opaque
    map yang bergerak harus punya onBeforeRender/renderOrder ≠ 0 (otomatis dikecualikan prepass). (2) Ubah GradeShader → samakan
    `GRADE_GLSL` (kalau tidak, selfTest gagal → kembali ke pass terpisah, optimasi hilang tanpa merusak gambar). (3) Uji identik:
    A/B kanvas byte per byte pada frame & waktu yang sama (performance.now dibekukan), optimasi nyala vs mati
    (`DepthPrepass.testRestorePrograms` = program shader asli tanpa suntikan).
  - Terukur (Playwright, Iris Xe, TDM 10 bot, rata 6 map): HIGH 1717×965 GPU 9.57 → 5.85 ms (−39%, p90 ±10.6 → ±6.1), CPU 3.0 → 2.75 ms,
    draw call ±160 → ±115; MEDIUM 5.0 → 3.4 ms; ULTRA 1280×720 35.4 → 19.0 ms (−46%), CPU 6.2 → 4.7 ms; LOW tetap. FPS nyata (rAF 90 Hz,
    resolusi dinamis aktif): asli bertahan 90 FPS hanya dengan skala 0.7 (1920×1200) / 0.8 (1717×965) → kini 0.9–1.0 (gambar lebih tajam
    pada 90 FPS yang sama). Identik: A/B 144/144 (4 preset × 6 map × 6 sudut, semua optimasi vs asli), kedalaman peta bayangan 36/36
    texel-per-texel, culling adversarial 32/32 + 32/32 (kontrol negatif tanpa sapuan: 12/16 beda), killcam (termasuk lensa 4×) 6/6,
    setelah konteks WebGL pulih 0 beda; ganti map 2 putaran: geometri/tekstur stabil; online 8/8; TDM bot 0 macet; 0 error konsol.
    Skrip lokal (scratchpad, bisa hilang): pw/ab_check.js (flag shadow|prepass|strict|post|all|neg), depth_check.js, ab_ring.js,
    ab_target.js (± neg), perf_prof.js (GPU per pass), perf_parts.js (atribusi + profil CPU), perf_ab.js, pass_time.js, overdraw.js,
    fps_real.js, opt_robust.js, kc_ab.js, post_neg.js. Dijaga tests/renderOpt.test.ts.

- Performa ULTRA, resolusi otomatis & diagnosa (laporan pengguna 2026-12-01: laptop teman Radeon 890M iGPU + RTX 4060, layar 165 Hz
  G-Sync, Chrome 158 — iGPU ULTRA Lonceng 43 FPS dengan F3 "layar 41 Hz / tepat waktu 98% / res ×1.0" walau skala Otomatis; RTX ULTRA
  90–132 FPS, "GPU …", kadang tersendat; "gas kerjakan semua", dikerjakan lewat workflow 8 agen + verifikasi & 2 reviewer). Terukur
  sebelumnya (Iris Xe 1717×965 TDM): ULTRA Lonceng GPU 33–35 ms = gtao 17–18, viewmodel 3.7 (HIGH 0.09), bloom 4.6 (HIGH 0.66).
  - Rantai ULTRA (`core/PostFX.ts`): dulu KEDUA buffer EffectComposer ber-MSAA 4× → tiap pass layar penuh (salin/campur GTAO, viewmodel,
    bloom, output) menulis 4 sampel + resolve warna & kedalaman (di ANGLE resolve kedalaman lewat shader). Kini SATU target MSAA `ms`
    (HalfFloat, `resolveDepthBuffer: false`) hanya untuk scene & viewmodel: scene → resolve → AoPass (GTAOPass di 0.75 resolusi
    `XCFG.gfx.ssao.scale`, campur AO resolusi penuh, blend `XCFG.gfx.ssao.blend` 0.85) → VmPass (kuad pengisi texelFetch menyalin hasil
    AO ke SEMUA sampel ms, lalu viewmodel di atasnya dalam satu render → kaca optik & efek aditif bercampur persis seperti dulu) →
    ResolveCopyPass → bloom/output/grading/ekor gabungan tanpa MSAA. Perutean buffer eksplisit (`route`). Kuad pengisi
    'postfx-msaa-fill' tinggal di vmScene saat ULTRA (hanya tampil di VmPass; kode yang menelusuri vmScene abaikan). HIGH/MEDIUM/LOW
    identik (A/B byte). Saklar uji di konsol `__ctx.engine.post`: `testLegacyChain(on)` (rantai lama), `testAoFull(on)`,
    `testExactBloom(on)`, getter `chain`. A/B dalam satu halaman saja (derau denoise GTAO acak per muat). Logika murni `chainPlan` /
    `scaledSize` di tests/postfx.test.ts. Terukur: ULTRA Lonceng GPU 33–35 → 12–13 ms (−63%; ao 3.1–3.5, vm 1.8, bloom 0.9), CPU −1 ms;
    rantai baru + GTAO penuh + bloom exact = rantai lama identik 18/18 (0 byte); bloom bawaan beda ≤ 1 LSB di tepi MSAA senjata.
    Skala AO = 0.75 (keputusan pengguna 2026-12-01 "ikuti saran"): ½ terbukti membuat AO ULTRA lebih GELAP, bukan sekadar lebih lembut
    (PSNR 36 dB, 3.4–4% piksel ≥ 8 level, fasad Lonceng −12% — buffer AO-nya sendiri lebih gelap). 0.75 (GTAO 1288×724 dari 1717×965):
    PSNR 47–49 dB vs penuh, 0.4–0.53% piksel ≥ 8, bias −0.12 level; ao 6.0–7.4 ms (½ 3.6, penuh 10.5–13.4) → ULTRA Lonceng total
    15.7–17.4 ms (dulu 33–35).
    Ikut diperbaiki: uniform vignette `uAspect` diisi dari frame pertama (dulu 1 sampai resize pertama → elips).
  - Taksiran refresh (`core/FramePacing.ts`, XCFG.pacing.refresh): dulu persentil 10 interval rAF → saat GPU kalah cepat Chrome
    memperlambat rAF ke laju GPU sehingga refresh terbaca = laju GPU (41 Hz di layar 165 Hz) dan semua frame "tepat waktu" → resolusi
    otomatis diam. Kini LENGKET: kadens lebih cepat langsung diterima (basis = kadens cepat ÷ k); lebih lambat hanya dengan bukti
    (interval bukan kelipatan 1.5–3 s, atau beban ringan dari timer GPU valid 1.5 s); basis < 48 Hz tanpa bukti beban ringan dibagi ke
    rentang wajar; basis F/k (k ≥ 2) harus juga menjelaskan ≥ 80% tick yang bukan kelipatan F (`rest`; dulu bisa terkunci ke ½ interval
    vsync = 330 Hz di layar 165). Lantai laju (`floor`): di skala minimum masih telat ≥ 4 s dan laju tidak membaik → target = laju itu
    (kelipatan vsync), dilepas bila tick kembali cepat (throttle 30 Hz Hemat Energi / Mode Daya Rendah).
  - Resolusi otomatis (`core/DynamicResolution.ts`): timer GPU dianggap tidak ada bila < 30 sampel valid dalam 3 s atau 3 s tanpa sampel;
    `changes` + `lastChange {t, from, to}` untuk diagnosa. `core/GpuTimer.ts`: bug LAMA — begin() menolak query saat > 6 menunggu dan
    end()/poll hanya jalan bila query aktif → setelah satu lonjakan GPU timer mati sepanjang sesi ("GPU …" teman RTX). Kini hasil dibaca
    tiap frame; query tertua dibuang bila tak tersedia `gpuQueryWait` 60 frame (`lostCount`, overlay "hilang N"); getter `stale`.
    Terukur (Iris Xe 90 Hz): GPU-bound 3 vsync → layar tetap 88.5–90.1 Hz (dulu 29.7), tepat waktu jujur 4–7%, skala 0.6 dalam ±4 s;
    ULTRA Otomatis 40 s: 89–90 FPS di skala 0.7, lonjakan 7 (dulu 858 = 33%, 65 FPS); HIGH stabil 1.0 tanpa osilasi.
  - Target resolusi di layar refresh tinggi (keputusan pengguna 2026-12-01 "usahakan resolusi jangan turun"; VRR/G-Sync tidak bisa
    dideteksi browser): XCFG.pacing.highRefresh { minHz 115, div 2 } → di panel ≥ 115 Hz resolusi otomatis mengejar ½ refresh PANEL
    (165 → 83 FPS, 144 → 72, 120 → 60, 240 → 120); batas FPS ½/⅓ → target yang lebih panjang; panel < 115 Hz identik dengan sebelumnya.
    FramePacing: `panelMs` (refresh panel = tercepat yang teramati, melambat hanya dengan bukti terkuantisasi — tahan VRR yang mengikuti
    laju GPU, tanpa kedip di sekitar 115 Hz), `dynDiv`, `dynBaseMs`, `dynTargetMs`, `lateFracFor(target, n)`; SEMUA keputusan resolusi
    (lateFrac, gpuBusy/gpuOver, budget naik, reset ceiling, lantai laju) memakai `dynTargetMs` (`fillDynResSample`), sedangkan "tepat waktu"
    F3 / kotak hitam tetap terhadap target tampilan (jujur soal ritme frame). F3: "skala otomatis ×s  target N FPS" + garis BIRU di grafik;
    "layar N Hz (panel M)" bila beda. Basis F÷k (k ≥ 2) yang lebih cepat dari taksiran hanya dipakai di awal sesi atau bila taksiran tidak
    lagi terlihat (`refresh.seenMin` 8 tick) — dulu kadens campuran 3:2 / 4:3 mengunci taksiran 2–4× terlalu cepat (330 Hz di 165).
    Lantai laju = kelipatan vsync terkecil yang membuat p95 frame tepat waktu (`floor.pct` 0.95), hanya bila memperpanjang target, lepas
    setelah ±1 s frame tepat waktu tanpa lantai (`floor.clearS`); statistik lantai hanya dari frame sejak `markLoad()` (dipanggil
    Game.startMatch → frame menu tidak lagi memicu lantai palsu). Terukur (simulasi 165 Hz di layar 90 Hz): 90 FPS → skala tetap ×1
    (target lama: turun ke 0.6–0.8); GPU-bound berat → tetap turun ke 0.6 dalam ±8 s; beban CPU tanpa timer → lantai, skala kembali 1.0
    ±26 s (dulu 0.6 permanen). Catatan (tidak diubah, perlu keputusan): di layar 90 Hz HIGH Lonceng bisa berhenti di 0.8 karena aturan naik
    (prediksi CPU p50 + GPU p90 × rasio piksel ≤ 0.9 × target) pesimis — frame nyata di 1.0 umumnya tetap tepat waktu.
  - Diagnosa jarak jauh (`core/HitchLog.ts`, XCFG.hitch, wiring `Game.bbPerf`): detektor stutter murni (frame > max(2 × median,
    median + 2 vsync), sebab: CPU / langkah fisika / ganti skala / program shader baru / resize / event game / tab / "luar-frame"; Long
    Animation Frames untuk frame > 50 ms dengan skrip terlama; hanya frame yang berakhir setelah match hidup). Entri 'perf' kotak hitam tiap
    60 s (+ "akhir match"): fps (frame main saja), layar Hz, % tepat waktu, 1% low, GPU avg/p90 (jendela sama), CPU, preset, W×H @pr, dpr,
    skala + perubahan + sebab, batas FPS, stutter + sebab, thread utama > 50 ms, memori. Laporan teknis: baris info + ukuran layar/dpr/thread
    CPU, bagian "stutter terakhir" (≤ 16). Error JS di kotak hitam membawa ringkasan stack (`stackBrief`). Batas pesan kotak hitam 240 → 640.
    Overlay F3: baris GPU ringkas + preset, baris "render W×H @pr  skala otomatis/tetap ×s  stutter 60 s N", "GPU tanpa sampel (valid N,
    disjoint M)". Timer GPU aktif sepanjang match (pemakai 'blackbox'). Antrean pemanasan `warmNext` dijeda selama match (dulu frame beku
    ±350 ms di detik pertama match pertama). Dijaga tests/hitchLog.test.ts, tests/blackbox.test.ts, tests/smoothness.test.ts.
  - Biaya JS per frame (identik byte per byte / bit per bit): `core/SceneMatrices.ts` — matriks dunia dihitung SEKALI per frame di
    Engine.render, hanya rantai yang terlihat (`scene.matrixWorldAutoUpdate` mati selama render); `core/renderSort.ts` — `opaqueSort` =
    painterSortStable three + kunci material virtual (bagian tubuh karakter balok berbagi satu material `BlockyCharacter.shared`,
    `userData.sortMatId`); `physics.step()` (Physics.stepWorld) tanpa pemetaan ulang O(n) Rapier. Terukur: JS HIGH −0.6 ms (−16%), ULTRA
    −1.1 ms (−21%), langkah fisika median 1.0 → 0.7 ms; A/B gambar 84/84 + killcam 12/12, Rapier bit-identik (tests/cpuFrame.test.ts).
    ATURAN: (1) jangan membaca `.matrixWorld` objek yang mungkin tersembunyi tanpa updateMatrixWorld dulu; rig karakter HIDUP yang
    disembunyikan (killcam, menonton rekan) diperbarui eksplisit di Game.render (hitbox raycast membaca matrixWorld langsung); objek yang
    bergerak di onBeforeRender memperbarui matrixWorld-nya sendiri. (2) Renderer baru yang menggambar karakter wajib
    `setOpaqueSort(opaqueSort)` (CharPreview sudah). (3) Loop game memakai `physics.step()`, bukan `world.step()`; upgrade Rapier → periksa
    test 'Physics.stepWorld' (memakai anggota internal Rapier 0.21).
  - Skrip lokal (scratchpad, bisa hilang): pw/v_*.js (v_perf_prof, v_perf_hitch, v_ab_ultra, v_aomean, v_dynres, v_diag, v_loaf, v_stale,
    v_ctx, v_warmq, v_qa_play), ab_ultra.js, perf_ultra.js, perf_hitch.js, perf_trace.js, perf_cpu.js; log di pw/verify/.
    Belum diuji di perangkat teman (890M / RTX 4060 / 165 Hz G-Sync) — butuh F3 & laporan teknis baru dari teman.

- Optimasi grafis O-01…O-11 (permintaan pengguna 2026-12-03: "optimasi besar grafis tanpa mengurangi kualitas grafik" → dokumen
  rencana dari Codex CLI atas brief Claude, `../Optimasi-Game-Aldy/output/Rencana-Optimasi-Grafis.md` — lokal, folder di sebelah repo;
  2026-12-04 "gas kerjakan semua"). SYARAT tiap butir: gambar IDENTIK byte per byte (A/B satu halaman, frame & waktu sama, kontrol
  negatif wajib terdeteksi); yang bergantung pembulatan perangkat keras hanya dipakai bila UJI MANDIRI per perangkat lolos
  (`Engine.verifyPost` sekali saat memuat map; gagal → jalur lama, gambar tetap benar). Jalur yang aktif tampil di F3 & entri 'perf'
  kotak hitam (`Engine.optState`: "optimasi prepass, bayangan R8, ekor gabungan, AO R16F, viewmodel kotak, bloom di Output, culling
  potongan") → laporan teman menunjukkan jalur mana yang lolos di GPU-nya. Semua angka di bawah: Iris Xe, ANGLE D3D11.
  - O-01 depth prepass TETAP NYALA (GPU Lonceng nyala vs mati: MEDIUM 4.00 vs 6.05, HIGH 7.12 vs 8.79, ULTRA 14.73 vs 17.77 ms).
    Saklar uji per perangkat: panel debug "Depth prepass (uji performa)" / `?prepass=0` (DEBUG) → `ctx.debug.prepass` (disinkronkan
    tiap frame ke `DepthPrepass.setEnabled`), F3 "prepass MATI". Keputusan nyala/mati per GPU menunggu laporan perangkat lain.
  - O-02 `LightField.finish()` (Game.loadMap, sesudah def.build): grid okupansi halus 0.5 u dilepas (RAM Meridian ±3 MiB, Apex ±3.4);
    `sample()` hanya memakai medan kasar → probe aktor sama persis; `bakeGeometry` sesudah finish = galat (sengaja).
  - O-03 lampiran WARNA target bayangan = R8, bukan RGBA8 bawaan three (warna tidak pernah dibaca: sampler PCF membaca depthTexture,
    cache menyalin kedalaman) → per target 4 → 1 / 16 → 4 / 64 → 16 MiB (MEDIUM 1024² / HIGH 2048² / ULTRA 4096²), 2 target per lampu
    (peta hidup + cache) = hemat 6 / 24 / 96 MiB memori GPU. Peta hidup lampu dibuat SENDIRI tepat sebelum three (`ShadowCache.ensureLive`,
    meniru WebGLShadowMap r186 kecuali format warna; three hanya membuat peta bila `shadow.map` null), target cache `slotTarget`; FBO R8
    tidak lengkap → RGBA8 (`core/glCheck.rtComplete`). Uji A/B `shadowCache.testLegacyColor(on, scene)`.
  - O-04 target AO & denoise GTAO (ULTRA) satu kanal R16F (GTAO & denoise menulis r = g = b): pembaca lewat `AO_RGB_GLSL`
    (`AO_RGB(t)` = .rrr / .rgb), `PostFX.aoSelfTest` (isi sama ke kedua format, banding bit per bit), `testAoLegacy`. Memori ¼ (±10.7 MiB
    di 1717×965); waktu pass AO di Iris Xe tidak berubah (0.94 vs 1.07 ms, derau) — dipertahankan untuk memori/lebar pita GPU lain.
  - O-05 `vfx/drawSpan.ts`: pool instans (serpihan, debris, selongsong, tracer) hanya menggambar [0, hidup tertinggi + 1) — slot mati
    bermatriks skala nol tidak menghasilkan fragmen; pool kosong tidak digambar (−1 draw per pool); sesudah tiap pemanasan pool digambar
    SEKALI (ANGLE menunda kompilasi sampai draw). Uji A/B `vfx.testFullDraw(on)`.
  - O-06 viewmodel ULTRA BERKOTAK: kuad pengisi, gambar viewmodel & resolve MSAA hanya di kotak layar `vmScreenRect` (+2 px; bidang
    dekat di ruang clip, lengan yang menembus bidang dekat tetap terbatasi) lalu kotak disalin balik ke buffer AO. `vmSelfTest`: (1) resolve
    piksel yang semua sampelnya sama = nilai itu persis (semua pola fp16), (2) resolve ber-scissor = resolve penuh di dalam kotak. Objek
    yang tidak bisa dibatasi (skinning, instancing, morph, points/line, onBeforeRender, ShaderMaterial, suntikan verteks tak dikenal —
    `VERTEX_SAFE_KEYS` hanya 'wskin1') → layar penuh. GPU viewmodel + salin p50 2.38 → 1.05 ms. Uji A/B `post.testVmFull(on)`.
  - O-07 `core/warmKey.ts`: pemanasan shader (Game.requestWarm) digabung lewat microtask & DILEWATI bila sidik keadaan (generasi konteks
    `Engine.ctxGen`, target, kabut, lingkungan, lampu, tiap material + versinya × `objFlags`, material tambahan) sudah tercakup pemanasan
    terakhir → OK pengaturan / ganti tombol / kecerahan / keluar ke menu tidak lagi memanaskan ulang (dulu ±4.6–5.1 ms sinkron + warmDraw
    2.6–3 ms CPU & 1.1–3.3 ms GPU; frame ULTRA 11 → 22 ms); benda / material baru selalu dipanaskan. `warmStats`, uji `testWarmAlways`.
  - O-08 HUD & papan nama: DOM ditulis hanya bila nilainya berubah (`Hud.set` untuk killcam & vignette; `Nameplates` transform dari
    posisi & teks terakhir; uji `noCache`).
  - O-09 clear kanvas sebelum render dunia dilewati bila latar scene = Color (WebGLBackground three membersihkannya lagi dengan mask
    dipaksa aktif), hanya tanpa scissor & XR. Uji `engine.testDoubleClear`.
  - O-10 `core/ChunkCull.ts` = pembungkus `renderer.renderBufferDirect` (satu jalan three untuk pass warna, proksi prepass, bayangan,
    normal GTAO, CubeCamera): tiap geometri statis grup map (`attach` di loadMap, `detach` sebelum dispose) dipotong CHUNK_TRIS 64
    segitiga BERURUTAN + kotak lokal per potongan & per SUPER 16; per draw 6 bidang frustum di ruang lokal (proyeksi × invers kamera ×
    matrixWorld) → potongan yang SELURUH kotaknya di luar satu bidang (marjin 0.05 + 1e-4·|d| ≫ galat float GPU) dilewati — semua titiknya
    di luar bidang yang sama → GPU tidak menghasilkan fragmen → gambar identik; sisanya digambar dalam URUTAN ASLI: rentang pertama lewat
    three, berikutnya `WEBGL_multi_draw` dengan keadaan yang masih terpasang, maks `MAX_RUNS` 4 rentang (celah terbesar yang dibuang;
    K = 8 hanya ±0.016 ms lebih baik); tanpa ekstensi = potong awal/akhir saja ("culling awal/akhir" di F3). Cache per geometri (PVM +
    maxRuns + marjin) → proksi prepass & normal GTAO memakai hasil pass warna. Jalur biasa bila material jamak / ShaderMaterial /
    displacement / hook render / suntikan tak terdaftar (`VERTEX_SAFE_PARTS`, mis. farDepth SkyMark), drawRange/grup khusus, atribut
    posisi/indeks berubah, kedalaman terbalik/logaritmik, XR. Hemat indeks 35–56% (rata sudut nav); GPU per frame: MEDIUM rata −0.16 ms
    (Apex −0.03 … Steel Yard −0.27 … Lonceng −0.46 ms = −13%), HIGH Steel Yard / Lonceng −0.31 / −0.45 ms (−5.5 / −7.5%), ULTRA −0.36 /
    −0.63 ms (−3 / −5%); CPU 19–54 µs per frame (hitung ulang hanya saat kamera bergerak). Bayangan: peta statis digambar sekali
    (ShadowCache) → culling bayangan hanya saat dibangun ulang (0–6% indeks). Saklar uji `?cull=0` (DEBUG) / panel debug.
  - O-11 komposit bloom di pass Output: blend aditif UnrealBloomPass dilewati, Output (HIGH) / Output + grading (ULTRA ekor gabungan)
    menjumlah bloom sendiri lalu meniru simpan fp16 tujuan blend. Rumus pembulatan per perangkat (`BLOOM_VARIANTS` 0 = fp16(a + b),
    1 = fp16(a + fp16(b)), 4 = emulasi bilangan bulat unit blend Iris Xe `blendEmuGlsl` — 0/1 beda 44 ribu / 363 ribu byte di Iris Xe)
    dipilih `bloomSelfTest` (data semua pola fp16 + gambar sungguhan, ekor terpisah & gabungan); kontrol negatif rumus 2/3/5/6 wajib beda.
    GPU bloom + salin + Output p50 1.27 → 1.05 ms. Uji A/B `post.testBloomBlend(on)`.
  - ATURAN: (1) suntikan onBeforeCompile baru yang MENGGESER verteks (angin, gelombang, z dipaksa) JANGAN didaftarkan di
    `VERTEX_SAFE_PARTS` (ChunkCull) / `VERTEX_SAFE_KEYS` (viewmodel) — tidak terdaftar = jalur biasa, aman; tests/chunkCull.test.ts
    memindai sumber suntikan terdaftar (tanpa tulis gl_Position/transformed/mvPosition). (2) Geometri grup map dianggap statis bagi
    ChunkCull (versi atribut berubah → jalur biasa otomatis); menggerakkan mesh lewat matriks tetap aman (PVM per draw). (3) Ubah
    GradeShader / OutputPass → samakan `GRADE_GLSL` & sumber Output O-11 (uji mandiri gagal → jalur lama, optimasi hilang diam-diam).
    (4) Upgrade three → tests/gfxOpt.test.ts & postfx.test.ts membandingkan asumsi dengan sumber three (WebGLShadowMap, parameter program
    `objFlags`, GTAO/denoise, UnrealBloomPass, resolve MSAA). (5) Membaca balik peta bayangan untuk uji: depthTexture bayangan ber-
    compareFunction (515 LessEqual) → texelFetch / sampler biasa TAK TERDEFINISI (ANGLE memberi konstanta → uji "identik" kosong) →
    salin dulu `copyTextureToTexture` ke DepthTexture tanpa compare, lalu floatBitsToUint. (6) Label optimasi baru di `optState` →
    cek panjang entri 'perf' (`BlackBox.MSG_MAX` 760; terpanjang ±746 dengan semua label + "MATI", tests/hitchLog.test.ts).
  - Terukur (identik): O-03/05/08/09 7 map × 6 sudut × 4 preset 42/42 per preset + kontrol negatif + petak peta bayangan; O-04 ULTRA
    42/42 + sabotase uji mandiri terdeteksi; O-06 9 skenario (reload, pisau, granat, pistol, ADS, lari, menoleh) × AO hidup/mati 0 byte;
    O-11 24 arah × ekor terpisah/gabungan + menembak + ADS + tanpa AO 0 byte; O-07 benda baru tetap dipanaskan (paksa lewat = 1 program
    baru terdeteksi), match 45 s 0 program baru; O-10 kanvas 22 464 sudut MEDIUM (semua node nav × 8 yaw × 3 pitch, 480×270) + 840 sudut
    resolusi penuh (7 map × 4 preset × 30) 0 beda, dua kamera berselang 0, kontrol negatif 35/35, peta bayangan 1024²/2048²/4096² +
    peta lingkungan + normal & kedalaman GTAO identik bit per bit 7 map × MEDIUM/HIGH/ULTRA (119/119, kontrol negatif terdeteksi);
    0 error konsol. Unit: tests/gfxOpt.test.ts, tests/chunkCull.test.ts (kontrol negatif mutasi 16/16), tests/postfx.test.ts.
  - Skrip lokal (scratchpad, bisa hilang): pw/baseline.js + bl_summary.js (pengukuran dasar untuk Codex), ab_safe.js (O-03/05/08/09),
    ab_ao.js + perf_ao.js (O-04), ab_vm.js + vm_why.js (O-06), ab_bloom.js + blend_time.js + perf_bloom_parts.js + fit_*.js / diag_bloom*.js
    (pencarian rumus O-11), warm_cost.js / warm_verify.js / warm_sigcost.js (O-07), o1_check.js (O-01), o10_ab.js (kanvas) / o10_deep.js
    (bayangan, lingkungan, GTAO) / o10_perf.js / o10_cpu.js (O-10), negctl_cc.py. Belum diuji di perangkat lain (HP, Radeon 890M,
    RTX 4060) — laporan F3 / kotak hitam teman dikumpulkan di `../Optimasi-Game-Aldy/laporan-perangkat/` (lokal).

- Mode HP (permintaan pengguna 2026-11-30: "dibuka dari browser HP → tampilan & kontrol langsung versi HP" + ide gyroscope; keputusan
  pengguna: aim assist HANYA terhadap bot, room bebas campur PC + HP; "gas kerjakan semua"). Angka di `XCFG.touch`, tata letak tombol di
  `core/touchLayout.ts`, setelan di Settings (localStorage settings yang sama).
  - Deteksi `core/Device.ts`: KEMAMPUAN (`(pointer: coarse)` + maxTouchPoints), bukan nama browser — laptop layar sentuh tetap PC, iPad
    ikut HP; setelan `mobileMode` Otomatis/HP/PC; `?mobile=1|0` untuk uji. `body.mobile` (+ `ios`, `ios-browser`, `no-fs`); markup memakai
    `.m-only` / `.pc-only`. Mode PC tidak berubah (TouchControls tidak dibuat).
  - Kontrol `core/Touch.ts` (TouchControls; Pointer Events multi-sentuh dengan pointer capture; `touchstart/touchend` preventDefault → tanpa
    klik sintetis — dulu tombol pause langsung "Lanjut" karena klik tiruan mengenai area gelap menu): joystick MENGAMBANG di zona kiri
    (x < 0.42, y > 0.16; matematika murni `core/touchMath.ts`: zona mati direntang ulang, lari = dorong ≥ 0.9 r dalam ±38° ke depan,
    kunci lari = lewati tepi atas + 44 px, sentuh joystick lagi = lepas), geser di sisi lain = bidik (lookRadPerPx × touchSens × skala
    optik), ketuk ganda = senjata sebelumnya (opsional: ketuk dekat crosshair = ADS), TEMBAK (tahan; sambil ditahan geser = bidik) +
    TEMBAK kiri opsional (gaya 3 jari), ADS ketuk = kunci / tahan, LOMPAT, JONGKOK, RELOAD, K-400, FLASH, PUKUL, tombol kontekstual
    AMBIL / TANAM / JINAK (`hud.pickup`, `bomb.canPlant/canDefuse`), FPS/TPS, SKOR, pause, CHAT (menu pesan cepat diketuk + baris "Ketik
    pesan tim"), MIC (voice online). Slot senjata HUD bisa diketuk (`Hud.onSlotTap`). Mati: ketuk = lompat (lanjut menonton); tombol sistem
    tetap. Input: `Input.touch` → actDown/actPressed/moveX/moveZ + tombol mouse virtual (TEMBAK = kiri, ADS = kanan); `captured` =
    touch.active (tanpa pointer lock; alur kunci mouse dilewati di touchMode).
  - Gyro `core/Gyro.ts`: devicemotion.rotationRate (°/s) menurut spesifikasi W3C yang BERLAKU dan implementasi Safari/Chrome:
    alpha = sumbu X perangkat, beta = sumbu Y, gamma = sumbu Z (koordinat potret: X kanan, Y atas, Z keluar layar). JANGAN ikuti
    deskripsi lama MDN (alpha = Z, beta = X, gamma = Y): versi pertama memakainya → laporan pengguna 2026-11-30 (video rekam layar iPhone
    landscape): HP dimiringkan atas-bawah → pandangan kiri-kanan, diputar kiri-kanan → diam (terukur dari video: gerak gambar horizontal
    ±1500 px vs vertikal ±48 px). Sudut layar `Device.screenAngle()`: `window.orientation` DULU (Safari iOS & Chrome Android sepakat,
    90 = HP diputar berlawanan jarum jam), `screen.orientation.angle` hanya cadangan — di Safari iOS angle bisa terbalik dari Android
    untuk rotasi yang sama (WebKit bug 254863). `touchMath`: `gyroToLook` (LOKAL: yaw = putaran sumbu atas-layar, pitch = sumbu
    kanan-layar, tanda = konvensi game, cos/sin tepat per 90°) & `gyroPlayerLook` (RUANG PEMAIN, setelan `gyroSpace` 'player' bawaan /
    'local': kiri-kanan = putaran terhadap sumbu tegak DUNIA dari gravitasi, gabungan sumbu atas-layar + keluar-layar, besar = putaran
    lokal yaw+roll dibatasi relax 1.41 × komponen dunia (GyroWiki/JoyShockMapper) → HP tegak/miring/hampir datar sama-sama bisa memutar
    badan 360°; atas-bawah = sumbu kanan-layar). Gravitasi = `accelerationIncludingGravity` dihaluskan 0.15 s; TANDA-nya dipelajari dari
    sensor (`upAlongScreen`: OS memutar layar mengikuti HP → selama HP tidak datar sumbu atas-layar condong ke atas dunia → tanda komponen
    = konvensi browser; suara ±30, tebakan awal `upPrior` iPhone −1 / lainnya +1 (spesifikasi)); tanpa data gravitasi → lokal. Zona mati
    lembut 0.03 rad/s, penghalus 12 ms, langkah ≤ 50 ms (tab kembali dari latar tidak melompat), kalibrasi bias ±1 s; mode Mati / Saat ADS
    (bawaan) / Selalu, sensitivitas tanpa optik & saat ADS (ikut zoom), balik X/Y, indikator langsung + status "layar N° · ikut badan" +
    petunjuk cek arah di Pengaturan. iPhone: izin `DeviceMotionEvent.requestPermission` diminta dari ketukan (Main Cepat / Main / room /
    Lanjut → `Game.mobileGesture`) & hanya HTTPS; Android langsung jalan.
  - Aim assist `game/aimAssist.ts` (murni): sasaran HANYA bot/dummy musuh (`Game.collectBots`: offline = AI non-remote + dummy Latihan,
    online = `NetStart.ents[].bot` — pemain manusia tidak pernah jadi sasaran, juga di room campur; pemain yang AFK dimainkan bot tetap
    bukan sasaran), kerucut 4.5° × (FOV kamera / FOV setelan), ≤ 75 u, harus terlihat (LOS); bidikan diperlambat sampai × 0.62 di tengah
    target + tarikan ≤ 6°/s HANYA saat pemain sedang membidik / bergerak, tidak pernah melewati target. Setelan `aimAssist` (bawaan ON),
    hanya pemain sentuh (PC & gamepad tanpa assist).
  - HUD/menu HP (hud.css "Mode HP"): radar 108 px kiri atas, killfeed tengah atas, chat di bawah radar (maks 4 baris), amunisi + slot
    (diketuk) + HP tengah bawah; lapisan sentuh di BAWAH #hud (z-index 1) tetapi di atas kanvas; menu bisa digulir & 2 kolom; "Main Cepat"
    (TDM lawan bot, khusus HP); petunjuk kontrol saat pertama main (`touchHintSeen`) & dari "Kontrol"; overlay "putar HP" saat potret;
    Pengaturan → tab "Sentuh & Gyro" (semua setelan + status gyro langsung + Aktifkan / Kalibrasi (hanya yang relevan tampil) + editor
    tata letak + petunjuk).
  - Editor tata letak + 3 TEMPLATE (permintaan pengguna 2026-11-30 sesudah tes HP: "semua tombol bisa diganti posisinya + 3 template
    yang bisa di-save"; `TouchControls.editLayout(templates, active, done)`): SEMUA kontrol bisa digeser & diubah ukurannya — 15 tombol,
    joystick ('stick': diameter 80–180 px; MENGAMBANG di zona kiri atau TETAP di posisinya = `TouchTemplate.fixedStick`, dipegang bila
    sentuhan ≤ `XCFG.touch.stick.fixedGrab` 1.7 × radius dari pusat alas, alas tetap selalu tampil), bar slot senjata & radar (elemen HUD
    'slots'/'minimap': skala 60–160 %, pegangan editor seukuran elemen sungguhan, pratinjau LANGSUNG lewat hooks.onPreview →
    `Game.applyHudLayout` → gaya inline `hudStyle` = pecahan area aman lewat calc(env(safe-area-inset-*)) + translate/scale; tanpa entri
    = posisi CSS bawaan). Bilah editor 2 baris (bisa dipindah atas/bawah ⇅): tab Template 1–3 (• = berubah), Joystick Mengambang/Tetap,
    ukuran item terpilih (rentang per jenis `itemSizeRange`), kepekatan (global), Reset (template ini → bawaan), Batal, Simpan (ketiga
    template disimpan & template yang sedang dibuka jadi aktif). Setelan `touchTemplates` (selalu 3, `cleanTemplates`; setelan lama
    `touchLayout` dimigrasi ke Template 1) + `touchTemplate` (aktif 0..2; Pengaturan → Sentuh & Gyro → "Tata letak tombol aktif" untuk
    ganti cepat); `touchOpacity`/`touchScale` tetap global. Posisi = pecahan AREA AMAN layar. Bawaan (tombol + joystick tetap) diuji tidak
    bertumpuk (≥ 4 px) & di dalam layar untuk 667×375 … 915×412.
  - Layar & sistem: viewport `viewport-fit=cover` + safe-area; Android: layar penuh + kunci landscape dari ketukan (`enterMobileFullscreen`);
    iPhone (tanpa Fullscreen API elemen): petunjuk "Bagikan → Tambahkan ke Layar Utama", `apple-mobile-web-app-capable`, manifest
    (`public/manifest.webmanifest`: fullscreen, landscape, tanpa file ikon) + ikon Layar Utama dilukis PROSEDURAL di kanvas
    (`ui/appIcon.ts`, data URL; hanya iOS); wake lock di semua match mode HP; getar Android (kena / kill / terkena, `haptics`; iPhone tidak
    punya vibrate); pause sentuh tanpa jeda kunci mouse. vercel.json Permissions-Policy + accelerometer / gyroscope / screen-wake-lock (self).
  - Room: `LobbyPlayer.mobile` / `Profile.mobile` (hello/join; host & fromState hanya menerima boolean true) → ikon 📱 di daftar room;
    tidak memengaruhi aturan.
  - Terukur (Playwright, Chromium emulasi HP + sentuhan CDP): Android 844×390 21/21 (deteksi, joystick jalan / lari / kunci / lepas, geser
    bidik, tembak + geser, ADS, lompat, slot diketuk, ketuk ganda ganti senjata, gyro, pause / lanjut, pesan cepat); iPhone 9/9 (petunjuk
    Layar Utama, tanpa tombol layar penuh, izin gyro diminta DI DALAM gestur ketuk Main Cepat, gyro menengadah, editor tata letak
    tersimpan); 667×375 / 740×360 / 932×430 tombol tidak menabrak HUD; online campur host PC + teman HP 12/12 (📱 di room host, joystick /
    bidik / tembak sampai host, posisi sama 0.000 u, 0 koreksi prediksi, aim assist teman hanya 8 bot — host manusia tidak); PC tidak
    berubah 8/8; regresi TDM bot (0 macet) & Bomb online 8/8; editor & template 19/19 (18 item tampil, Template 2: tembak/slot/radar/
    joystick tetap/ukuran lompat tersimpan, pratinjau radar langsung, posisi di match sesuai, joystick tetap menggerakkan & sentuhan jauh
    darinya = bidik, ganti ke Template 1 = bawaan, Batal tidak menyimpan, bertahan setelah muat ulang); 0 error konsol. Skrip lokal
    (scratchpad, bisa hilang): pw/mobile_check.js [android|ios] [map], mobile_ios.js, mobile_small.js, mobile_online.js, mobile_pc.js,
    mobile_layout.js, live_mobile.js [URL]. Dijaga tests/mobile.test.ts.
  - HP sungguhan (pengguna punya Android + iPhone): iPhone 2026-11-30 → sumbu gyro salah (lihat Gyro di atas), diperbaiki; emulasi
    sesudahnya: Android (window.orientation 90, gravitasi spesifikasi, HP miring 30°) putar badan → Δyaw 0.505 / Δpitch 0.000 rad,
    mengangguk → Δpitch 0.545; iPhone (window.orientation −90 + screen.orientation.angle 90 terbalik + gravitasi terbalik) mengangguk →
    naik saja, putar badan → kiri saja, tanda gravitasi dipelajari −1. Video review pengguna dianalisa dengan ffmpeg (lembar kontak frame
    bertanda waktu + korelasi fase gerak gambar per frame — skrip lokal scratchpad video/motion.py). Belum: konfirmasi ulang di HP
    sesudah perbaikan, performa GPU & panas HP, memori tab Safari, data seluler (NAT) butuh TURN (belum dipasang) → HP sebaiknya jadi
    teman, bukan host. Safari biasa (bukan Layar Utama) memakan ±¼ tinggi layar untuk bar alamat + tab.

- QA menyeluruh (permintaan pengguna 2026-11-30: "QA & cek seluruh game — bug/error/mesin gagal/error tak terlihat yang merusak
  pengalaman, langsung perbaiki"). Skrip lokal (scratchpad, bisa hilang): pw/qa_play.js <preset> <map:mode:detik,...> [mobile] (match bot
  per map/mode di SATU halaman; invarian tiap 250 ms: NaN posisi/kamera, HP 0..100, hidup dengan HP 0, isi ≤ magazen, cadangan ≥ 0,
  keluar map, bot MACET = niat gerak > 0.3 di ≥ 80% sampel tetapi berpindah < 0.6 u per 5 s (PATROL/INVESTIGATE; jejak & niat dicetak),
  skor TDM = jumlah kill tim, kill ≤ death; frame p50/p95/p99/maks + penyebab frame > 50 ms (event bus terakhir, GC, ganti skala
  resolusi); frame HITAM (readPixels 9 titik tiap 30 frame); error WebGL; konsol/pageerror/promise), qa_hitch.js (program shader baru
  saat match mulai), qa_prof.js / qa_prof2.js (profil CPU CDP khusus frame lambat), qa_draw.js (draw (program, VAO) pertama ↔ frame
  lambat), qa_block.js (collider di jalur bot), qa_walk.js (pemain menempuh jalur bot macet), qa_botpath.js (reproduksi jalur bot),
  qa_leak.js (12 match, 6 map × 2), qa_weapons.js (40 senjata: pasang, tembak, ADS, reload, pistol, pisau).
  - Diperbaiki: (1) frame pertama match PERTAMA ±0.4–0.5 s macet: program karakter ('char-probe') & serpihan baru dikompilasi saat
    karakter pertama digambar (pemanasan di menu belum punya karakter) → `BlockyCharacter.warmMaterials()` (material contoh, fungsi
    bersama `charMaterial`) ikut `Engine.warmup` → 0 program baru saat match mulai (MEDIUM). (2) Bot BOLAK-BALIK: rute jalur ditulis dari
    node dalam spawn dengan urutan tetap & dimulai ulang tiap kembali patroli → bot di ujung spawn / yang selesai investigasi berjalan
    mundur ke awal rute lalu balik (Lembah Lonceng TDM 250 s: 4–5 kejadian ±10–18 u) → `entities/routeEntry.ts` (murni): rute DILANJUTKAN
    dari ruas terdekat posisi bot (lane tetap, tanpa Math.random) → 0 kejadian. (3) Bot DIAM di es sungai Lonceng ±15 s: detektor macet
    me-reset bila bergeser > 0.5 u, termasuk goyangan/langkah samping pemulihannya sendiri → tak pernah jalur ulang; kini juga jendela
    jangka panjang (bukan ENGAGE): berpindah bersih < `XCFG.bots.stuckProgress` 2 u per `stuckRepath` 3 s → jalur ulang, gagal ke-2 di
    tempat sama → tujuan dilewati (node rute berikut / eksplorasi / kembali patroli); `direct()` menolak node lebih curam dari
    `directSlope` 0.9 (naik), mis. puncak tangga sungai 3 u tepat di atas es.
  - Terverifikasi bersih: 6 map × TDM/Eliminasi/Bomb MEDIUM (+ HIGH 4 map, ULTRA 2 map, mode HP 3 map): 0 NaN, 0 keluar map, 0 frame
    hitam, 0 error WebGL, skor TDM = kill, kill ≤ death, 0 bot macet sesudah perbaikan (Lonceng TDM 250 s + Eliminasi 200 s, Meridian,
    BH, SY, Boston, Arunika); online Bomb 8/8, room campur PC+HP 12/12, pindah host (host baru, match lanjut); 12 match lintas 6 map:
    heap/tekstur/listener bus stabil (geometri & program naik lalu datar = cache model senjata); 40/40 senjata; sapuan menu PC & HP;
    pindaian kode (tanpa catch kosong, listener global sekali pakai / dilepas). Unit test baru tests/botRoute.test.ts.
  - Tidak diubah (dilaporkan): pembuatan AudioContext pertama (klik menu pertama) 60–200 ms main thread — sekali di menu, bukan saat main
    (di uji otomatis tanpa gestur tampak di awal match); frame native ±0.4 s sangat jarang (1× per ±4 menit, tidak bisa direproduksi,
    di luar JS — kemungkinan proses GPU/driver); peringatan kompiler D3D X4122 / X3595 dari shader three.js (FXAA/tone mapping) — tidak
    berdampak; bot INVESTIGATE berbalik arah saat ada suara baru (perilaku, bukan macet).

- QA menyeluruh #2 (permintaan pengguna 2026-12-02: "QA/testing menyeluruh — mode, senjata, map, gameplay, UX, security; bug/error tak
  terlihat/map bolong/glitch/nyangkut, langsung perbaiki"; workflow: 9 agen penemu → triase → 8 grup perbaikan berkepemilikan file
  terpisah; verifikasi, review & sisa lintas-grup dikerjakan langsung sesudah token workflow habis). 96 temuan → 83 diperbaiki,
  20 dibuang/duplikat, 10 keputusan pengguna (di bawah). Skrip lokal (scratchpad, bisa hilang): pw/qa_<area>/ (mode, senjata,
  mapvisual, mapgerak, ux, online, stabil, security, statik) + pw/qa_g1…g6, qa_g4fix (verifikasi tiap grup), qa_verify/ (smoke).
  - Kritis: (1) teman BEKU sesudah "Main Lagi"/"Ulangi" online — perintah ClientRep match lama (seq ±1700) mengunci antrean host baru →
    EPOCH match (16 bit bawah seed) di header paket: CMD [MSG.CMD][n][epoch u16] + n × 17 B, SNAP [MSG.SNAP][epoch u16]…; host/klien
    membuang paket epoch lain; jaring pengaman `CommandQueue` (seq awal ≤ SEQ_RESTART_GAP jauh di bawah lastSeq pada antrean kosong =
    sesi baru). (2) "hit hantu" — host menembak dengan bidikan SESUDAH recoil klien → klien menandai perintah dengan bidikan SAAT
    tembakan pertama sejak perintah lalu (`Ballistics.shotAim`/`noteShotAim`) + TAG nomor tembakan di bit 6–7 `held`
    (`shotTagBits`/`shotTagOf`); host `sync.ShotAim` (cincin 3 slot, kedaluwarsa 6 perintah) → `ctx.net.shotAim` di fireOne.
    (3) game BEKU total saat ambil/tukar senjata tertua dari 6 yang tergeletak (WeaponDrops.pickup melepas `d` dulu) + loop tahan
    exception: `GameLoop` menjadwalkan rAF berikutnya PALING AWAL & tiap fase (beginFrame/fixedUpdate/update/render/endFrame)
    try/catch, `EventBus.emit` mengisolasi tiap handler, `reportCaught` (konsol + kotak hitam, maks 1×/s per sumber; `caught.count`,
    `loop.errors`) — ATURAN: exception tidak lagi membekukan game, jadi uji otomatis WAJIB memeriksa error konsol "[loop …]"/"[event …]".
    (4) memanjat dinding/tebing curam dengan lompat berulang sampai keluar map (Rapier menganggap kontak bernormal sedikit ke atas =
    menapak) → `PlayerController.footing()` (sapuan bola turun; landai ≥ maxSlopeClimb, atau tepi yang muka atasnya landai) satu-satunya
    pengisi coyote/lompat; menempel tanpa pijakan = melayang dibatasi `XCFG.player.steepHoverMax` 0.3 s / `ledgeHoverMax` 2.5 s
    (mendorong tepi peti/meja — naik meja Boston tetap), lalu gravitasi; coyote < 0 = lama melayang (tetap di CtrlState → prediksi
    online identik); proyeksi lereng hanya untuk lereng ≤ maxSlopeClimb; kecepatan jatuh = gerak nyata saat KCC menahan turun.
    + BARRIER di atas tebing batas Lonceng & Arunika sampai Y 40. Dijaga tests/climb.test.ts. (5) Keamanan P2P: lihat di bawah.
  - Online & keamanan: host memvalidasi data host di klien (`cleanKillWeapon`, `parseStatsRow`, `parseHitEvent`, `parseMState`,
    `protocol.netNumOk` / NET_NUM_MAX — satu NaN dulu membuat kamera klien NaN permanen), batas efek per snapshot (MAX_FX 32,
    maxShotFx); anti speed-hack `sync.CmdBudget` (perintah kejar hanya dengan jatah waktu nyata, slack 0.2%); 'look' = ganti karakter
    di tengah match tersiar (maks 1 setVariant/s); pesan AFK dibatasi (`afkNoticeDue`). Session: bergabung ulang WAJIB bukti tab
    (`tabSecret` 128 bit di sessionStorage `studwarfare.rejoinsec.v1`; dikirim SHA-256 terikat id signaling host, hanya lewat WebRTC;
    `rejoinVerdict`); host: koneksi tertunda ≤ PENDING_MAX + jatah koneksi baru, offer hanya dari id yang diberi welcome, 'bye' signaling
    DIABAIKAN, `Peer.limitRel` 16 KB / 30 pesan/s (burst 60) sebelum JSON.parse, aksi room 8 beruntun lalu 6/s (aksi keadaan terakhir
    disimpan & diterapkan belakangan), banjir ±10 s → dikeluarkan, ping dengan nonce kripto (dulu stempel waktu bisa dipalsukan);
    klien: hanya welcome/deny yang DITUJUKAN ke dirinya, deny ditahan helloEvery (welcome host asli menang); tab yang digantikan
    → `ClientEnd` 'replaced' ("Kamu bergabung lagi dari tab/perangkat lain"). Id signaling, kode room & nextCode = acak kripto
    (`randomHex`, `gameFlow.cryptoRandom`). Lobby: `cleanName` NFC + buang karakter tak terlihat/pengisi Hangul, wajib huruf/angka;
    `fromState` maks 2 × teamSize pemain & satu host; `parseRoomCode` aman untuk %-escape rusak; Acak Tim tidak mereset siap teman
    simulasi. SQL: `submit_match` pg_advisory_xact_lock per user (batas laju tidak bisa dilewati RPC paralel); keepalive.sql hak
    dicabut; api/keepalive.js tidak menggemakan respons/exception, CRON_SECRET dibanding digest SHA-256.
  - Alur game (`src/game/gameFlow.ts`, murni + tests/gameFlow.test.ts): kunci mouse ditolak beruntun / tanpa Pointer Lock → menu pause
    + pesan (bukan layar klik tanpa akhir); HP diputar potret di tengah match → pause; gamepad X ditahan di zona = tanam/jinak C4;
    ganti preset di tengah match/room DITUNDA (`presetPending`, tersimpan, dipasang saat kembali ke menu utama, `blackbox.closingAtMenu`
    tanpa banner "tidak normal"); Main Lagi/Ulangi room mengecek syarat Mulai dulu (`restartCheck`), gagal → teman dapat 'abort';
    crosshair dinamis = spread senjata yang dipegang (`crosshairSpread`); panel debug: god/noclip/label bot/tempo/dummy/Stress Test
    nonaktif saat online + god hanya offline (TeamManager); material karakter di-dispose tiap match (`BlockyCharacter.dispose`);
    Loadout Latihan langsung dipakai (`equipNow`); pesan tombol menu per perangkat (`menuKeyHint`).
  - Senjata & match: hasil match beku sesudah diputuskan (`TeamManager.matchDecided` ENDED/RESULTS: granat yang meledak sesudahnya
    tidak membunuh/menambah skor); penyangga klik pisau & F (`Melee.queueMelee/runMeleeQueue`, = pressBuffer senjata api); granat
    4/5 saat reload / 1–3 saat angkat/lempar granat diproses (`Entity.nadeNext`); tukar senjata mereset jadwal tembak/kokang
    (`Gun.resetSchedule`); granat menahan BARRIER sejak awal (EARLY_GROUPS); flash tidak membutakan pemain yang sudah mati;
    medali streak = Entity.streak (reset per ronde); cincin masak granat memakai sumbu jenisnya (flash 1.6 s).
  - C4 jatuh (Bomb): grup `GROUPS.C4` (tidak bertumpu di mayat/senjata dibuang), relokasi ke node nav terdekat 3D yang tidak lebih tinggi
    (`BombRules.nearestNode3D`; dulu teleport ±47 u ke panggung B), cek "terjangkau" (titik pijak + kapsul berdiri muat + node selevel),
    keluar map = di bawah node terendah − outBelow (hangar Apex & es Lonceng sah), maks 3 relokasi per jatuh, tanpa lemparan ulang;
    angka di BOMB_CFG.c4 (outBelow, relocMaxDist, maxRelocs, reachLevelTol, reachNodeR).
  - Bot: jalur lurus (`physics.walkLine`, XCFG.bots.walk) = sapuan SILINDER selebar kapsul terhadap STATIC + BARRIER + sampel tanah tiap
    ≤ 2 u (dulu sinar LOS buta terhadap pagar BARRIER/pegangan tangga/tepi bordes); reload saat INVESTIGATE (`reloadIfLow`); Apex:
    baji ambang pintu samping kabin VTOL (R_VD) = sebab pasti bot macet di pintu; Steel Yard: node antara AISLES + PALET_HM digeser 1 u.
  - UI/UX: toast bertumpuk maks 3 di kolom `.cue` (tidak menimpa prompt); prompt menyebut tombol perangkat (`actionPrompt`: HP/gamepad/
    keyboard); chat HP "Ketik pesan" bisa dipakai (`onTap` touchend + preventDefault, jaga blur 300 ms); "Reset ke bawaan" hanya
    pengaturan (`KEEP_ON_RESET` / `RESET_KEYS`, test mewajibkan tiap kunci masuk tepat satu daftar); escape nama/label di killfeed,
    kartu "Dibunuh oleh", MENONTON, banner = textContent; Tab/Spasi bekerja di menu (dicegah hanya saat bermain); tata letak sentuh
    selalu di dalam area aman; teks basi Bomb (tukar sisi) diperbarui; pemanasan efek bintang kill; HUD chat/killfeed di jendela kecil.
  - Render & stabilitas: `Engine.warmDraw` (satu render pemanasan sungguhan di awal frame berikutnya: varian kedalaman bayangan per
    material & program ber-kulit Venny + normal GTAO ULTRA → tanpa frame 33–56 ms saat match mulai / Venny pertama mati; cache bayangan
    mati selama render itu → peta disalin ulang penuh, gambar identik); mayat Venny disiapkan saat spawn; devicePixelRatio berubah
    tanpa resize (pindah monitor) diterapkan; konteks WebGL pulih: `ShadowCache.reinstall` & envRT lama tidak di-dispose (tanpa
    peringatan 1282), resolusi otomatis `hold(3 s)`; AudioParam tidak pernah menerima NaN.
  - Map: Lonceng — rok daun pinus/pohon raksasa = hull, z-fighting (piramida pasar, CT_1, aling-aling spawn Biru, …), air mancur
    `latheHulls`, tongkat permen B_COL tertutup, 6 tiang lampu ramp Utara, retak geladak, sasis lokomotif & menara gerbang spawn = visual,
    soffit atap limas, pahatan tebing meruncing di sudut (`LcRockFace.taper`). Arunika — pahatan tebing meruncing (sudut terbuka
    tertutup), z-fighting pintu palsu/pot/peti. Apex — z-fighting barikade bunker & sayap VTOL. Brick Hall — berkas skylight mundur
    0.05 dari lemari arsip, pegangan tangga samping `beamCollider`. Boston — nosing tangga, konter/kios `bosColShape`. Meridian —
    papan barikade. Steel Yard — tutup dalam ban mobil, peti atas tumpukan rata. Alat baru tests/geoCheck.ts (`zFights`).
  - Catatan pengukuran: smoke 2026-12-02 pertama "macet" 10 + 43 menit = laptop masuk Modern Standby (Event Log Kernel-Power 506/507,
    lid / baterai) → rAF berhenti; uji panjang perlu laptop tetap menyala (skrip lokal keepawake.ps1 = SetThreadExecutionState).
  - Keputusan pengguna atas 11 butir terbuka (2026-12-02, sesudah push 58ff690): DIBIARKAN — MODE-03 Bomb solo pemain selalu Biru =
    bertahan ("kalau mau Merah itu keputusan pemain", lewat Main Bareng), MODE-08 spawn kill TDM (SY 15% / BH 9% ≤ 1.5 s sesudah
    perlindungan), SEN-12 bot menembak dada di balik cover saat hanya kepala terlihat (= GDD §11.3/§11.4), MAPGERAK-03 atap & sayap
    VTOL Apex bisa dipijak lewat tumpukan kontainer, MAPGERAK-06 berdiri di atas pagar 1.2, SEN-01 jumlah peluru AUTO di akhir
    semprotan online beda 1 (±8% semprotan; jadwal tembak host memakai waktu host). DIKERJAKAN — MAP-14 collider tebing Arunika pola
    Lonceng (lihat bagian Candi Arunika), ONL-03 pembawa C4 terputus → C4 TETAP dibawa slotnya yang kini dimainkan bot
    (`HostRep.onPeerLeft` tidak lagi menjatuhkan C4; `BombSystem.dropIfCarrier` dihapus; tests/netcode.test.ts), SEC-12-infra (CRON_SECRET
    = pengguna mengisi env di Vercel — api/keepalive.js SUDAH menolak tanpa Bearer yang cocok begitu env ada, Vercel Cron mengirimnya
    sendiri; TURN belum dipasang — ATURAN bila dipasang: kredensial berumur pendek dari fungsi serverless, BUKAN VITE_TURN_* statis di
    bundle; cache leaderboard `lb_cache_*` di accounts.sql, lihat "Akun & leaderboard"). DISERAHKAN ke Claude — SEC-02-arch autentikasi
    kanal signaling: mitigasi sekarang dipertahankan (penyerang harus sudah tahu kode room; host palsu hanya mendapat bukti terikat
    id-nya sendiri, tidak bisa menyentuh match asli; autentikasi penuh butuh kanal privat Supabase / rahasia di link undangan).
    DIKERJAKAN (opsi A, pengguna: "A saja demi keamanan game ini") — SEC-06-prod: `src/core/debugGate.ts` (`DEBUG` = dev server
    `import.meta.env.DEV` atau URL `?debug=1` persis; `debugAllowed` murni) menggerbangi SEMUA alat uji di situs publik: panel debug `
    (god mode, kamera noclip, label bot, slow-mo, Stress Test; baris "Panel debug" di layar Kontrol ikut disembunyikan), konsol
    window.__game / __ctx (main.ts), simulator jaringan ?netlag/?netjitter/?netloss (Peer NETSIM), ?autostart (Game.boot) & ?signal=local
    (Signaling.onlineConfigured) — dulu link room bisa disisipi &netloss=90 / &signal=local untuk merusak koneksi korban. F3, ?map= &
    ?mobile= tetap untuk semua orang. Terukur di build produksi (vite preview): tanpa ?debug=1 6/6 tertutup, dengan ?debug=1 semua aktif;
    tests/debugGate.test.ts (+ penjaga sumber: tiap pintu memakai DEBUG, satu-satunya debugPanel.toggle). ATURAN: alat uji / parameter
    URL uji / global konsol BARU wajib lewat `DEBUG`.
  - Sisa lintas-grup & verifikasi (dikerjakan langsung sesudah workflow berhenti): tab yang digantikan → pesan 'replaced'; judul
    Loadout di Latihan "— langsung dipakai" (`MenuApi.loadoutNow`); catatan preset di Pengaturan → Grafik; REGRESI walkLine yang
    ditemukan smoke: bot di TENGAH tangga Brick Hall gagal cek ketat untuk semua kandidat (garis lurus keluar dari tepi tangga) →
    `startNode` memilih node arsip di balik pegangan → nyangkut. Kini `botTactics.pickStartNode` bertingkat: walkLine → cek lama
    (`TacticalBot.losDirect`: sinar dada + dua sinar lutut) → node terdekat, dan node yang sedang dihindari (jalur ulang sesudah
    macet) tidak dipilih lagi (dulu `nav.nearest` mengabaikan `avoid`). Kantong lama Steel Yard (dinding kontainer Pos Jaga × sudut
    peti PETI_PG_SW berotasi, celah 0.38 u) = sudut buntu, bukan jebakan (cek lama pun gagal di sana).
  - Terverifikasi (2026-12-02): tsc, 1085 test / 57 file, build; smoke MEDIUM 7 map × TDM/Bomb/Eliminasi/Latihan (13 run): 0 NaN,
    0 keluar map, 0 frame hitam, 0 error WebGL/konsol baru, frame p50 11.1 / p95 11.3 ms; ULTRA (Lonceng TDM, Apex Bomb) & LOW
    (Arunika Bomb, Boston TDM) bersih; bot 150 s BH (60 kill) / SY (82) / Lonceng 120 s (38): 0 macet; pemain di semua slot spawn
    BH/Boston/SY jalan & lari 2.5 s: 0 tertahan, kecepatan tetap (8.1/11.48, SY 9.0/12.75); online host + 2 klien (qa_online/tdm.js)
    27/30 — gagal M2 (beban/bot; terisolasi 24 tembakan: 12 kena prediksi = 12 dikonfirmasi host), M9 (koreksi awal match 4 =
    baseline), M10 (skrip menunggu PLAYING 2 s, hitung mundur 3 s); Main Lagi & Ulangi: klien bergerak (lastSeq host = seq klien,
    koreksi 1–2); klien nakal (robust.js) K1–K5 & K7 lulus, K6 = slot spawn menghadap dinding (artefak); mode HP Android 21/21 +
    18/18 (chat ketik), iPhone 667×375 20/21 (positif palsu: baris chat terpotong overflow masih dihitung); sapuan menu 0 error baru.

- Main Bareng / room (permintaan pengguna: kumpul teman dalam 1 lobby, 5v5, slot kosong diisi bot) + ONLINE (disetujui pengguna: stack
  100% gratis — WebRTC host–client P2P, signaling Supabase Realtime, frontend Vercel, TURN opsional; GDD §1 menyebut WebSocket —
  menyimpang karena syarat gratis tanpa server game). Akun Supabase/Vercel milik pengguna: JANGAN membuat/menyambung akun sendiri.
  - Logika murni `game/Lobby.ts` (diuji tests/lobby.test.ts): kode room 6 karakter (alfabet tanpa I/O/0/1, tampil "XXX-XXX", link `?room=`),
    2 tim × XCFG.lobby.teamSize (5) slot, pemain pertama = host (selalu siap), masuk ke tim yang manusianya lebih sedikit, maks 10 orang;
    slot kosong = bot (nama tetap per slot: Biru names[0..4], Merah names[5..9]) bila `fillBots`; pindah tim (reset siap), siap, keluarkan,
    acak tim seimbang, setelan (mode/target/waktu/ronde/kesulitan/isi bot) hanya host; canStart = host + semua siap + tiap tim ≥ 1;
    `roster(meId)` → susunan match; `toState()` / `Lobby.fromState(s, meId)` = cermin room di klien. `cleanName` (huruf/angka/spasi/_.-,
    maks 16) → aman untuk innerHTML (HUD killfeed!); nama dari jaringan tetap di-escape (Menus `esc`).
  - Jaringan (`src/net/`, angka di XCFG.net): `Signaling.ts` (LocalSignaling = BroadcastChannel antar-tab untuk uji tanpa akun;
    SupabaseSignaling = kanal broadcast per kode room, pustaka dimuat lazy (chunk terpisah); `onlineConfigured()` = env VITE_SUPABASE_URL +
    VITE_SUPABASE_ANON_KEY dan bukan `?signal=local`; `iceServers` = STUN Google/Cloudflare + VITE_TURN_*); `Peer.ts` (RTCPeerConnection,
    kanal 'r' reliable JSON + 'u' unreliable biner maxRetransmits 0; simulator debug `?netlag=&netjitter=&netloss=`); `Session.ts`
    (NetHost: hello → welcome/deny started|full → offer/answer → 'join' → room disiarkan; aksi klien team/ready/loadout divalidasi host,
    `cleanLoadout`; NetClient.join: hello diulang 1×, tanpa jawaban XCFG.net.helloTimeout → notfound, total connectTimeout);
    `protocol.ts` (perintah 17 B: seq, gerak, yaw/pitch 16-bit, tombol ditahan H + impuls I, viewTick; snapshot: entitas ±40 B, keadaan
    gerak SENDIRI f64 (f32 membuat KCC yang menempel dinding berbeda hasil → koreksi berantai), granat, efek tembakan & lain-lain);
    `sync.ts` (HostClock, InterpBuffer, CommandHistory, CommandQueue: perintah telat → pemain remote DITAHAN (tanpa mengarang masukan),
    antrean > cmdCatchUp → 2 perintah/tick, idle > 0.25 s → masukan nol); `start.ts` (susunan match + `parseStart` memvalidasi pesan host);
    `NetMatch.ts` (HostRep: perintah → niat gerak sebelum KCC, senjata remote SETELAH world.step lewat `game/PlayerActions.driveWeapons`
    (aturan senjata sama persis dengan pemain lokal), snapshot 30 Hz per klien (ack + keadaan sendiri; antrean kirim klien > backlogSlow
    → klien itu 15 Hz selama slowHold s, efek tembakan dibawa ke snapshot berikut), event reliable spawn (+loadout/varian)
    / kill / assist / hit (hanya penyerang & korban) / mstate / boom / stats tiap 1 s / notice / abort, lag compensation = riwayat
    matrixWorld hitbox per frame (jarak ≥ ½ tick, label `fixedIndex − 1 + alpha`) di-rewind ke viewTick penembak ≤ 250 ms;
    ClientRep: perintah per tick (dikirim tiap tick + 2 sebelumnya), rekonsiliasi (setState host + putar ulang `quiet`), koreksi visual
    `smooth` meluruh 120 ms, boneka diinterpolasi dengan jeda ADAPTIF `SnapStats` (interval median + keterlambatan p95 + 1 tick
    + 1 interval bila paket hilang, 3…12 tick, naik cepat/turun pelan) + ekstrapolasi ≤ 3 tick saat snapshot telat, efek tembakan/
    granat/suara dari snapshot, HP sendiri dari snapshot; serangan sendiri yang kena → `ctx.net.predictHit` (dari TeamManager.applyDamage
    di klien) → 'hit' {predicted} instan, `HitLedger` melewati konfirmasi host yang sudah tampil (prediksi meleset → tampil saat konfirmasi)).
  - Ping (permintaan pengguna "perbaikan ping"): NetHost ping/pong reliable tiap XCFG.net.pingEvery s (EMA), siaran 'pings' →
    room (chip per pemain, `Menus.updatePings` tanpa menggambar ulang), `Entity.ping` lewat 'stats' (−1 bot, −2 host, −3 belum terukur)
    → kolom Ping papan skor online, peringatan HUD `.ping-warn` ≥ pingWarn (150 ms), overlay F3 (ping, interp, Hz snapshot, koreksi).
  - Game: `ctx.net.role` offline|host|client (+ seed spread `shotRandom` = seed ^ id ^ tembakan ke-n per nyawa → spread prediksi = host).
    Room yang dibuat selalu membuka NetHost; Mulai dengan ≥ 1 teman terhubung → match online (id entitas per slot: Biru 1…5, Merah 6…10;
    pesan 'start' dulu, lalu spawn tersiar); tanpa teman → match lokal seperti biasa. Klien: semua entitas lain `puppet` (tanpa KCC/AI),
    damage/spawn hanya dari host (TeamManager.applyDamage return di klien), `MatchManager.startPuppet/applyNet`. Online: tanpa jeda penuh,
    slow-mo akhir match & slowmo debug (waktu host = klien); buang/ambil senjata & Latihan offline saja; killcam tetap jalan.
    Host memilih "Akhiri Match" → 'abort' (semua ke room, pesan di status room); host HILANG → pindah host (lihat "Pindah host & AFK");
    klien keluar / terputus di tengah match → slotnya dimainkan bot (HostRep.onPeerLeft → setAfk 'gone'; bisa bergabung ulang).
    Hasil: host "Main Lagi" (mulai lagi untuk semua; status siap tidak direset online) / klien menunggu.
    `GameLoop.setKeepAlive(true)` saat host: Worker (blob) menjalankan frame tanpa render bila rAF berhenti > 100 ms (tab di belakang).
  - UI (Menus.showLobbyHome(back, code, message) / showRoom(notice) / refreshRoom, CSS hud.css): Gabung = koneksi sungguhan dengan pesan
    gagal (notfound/full/started/timeout/failed); badge status (Menyiapkan / Online — n teman / Uji lokal / Terhubung ke host);
    aksi room lewat `MenuApi.roomAct` (host: ubah + siarkan; klien: kirim ke host); "+ Teman simulasi" hanya host & hanya dengan DEBUG (dimainkan bot).
  - Terukur (2 jendela Chromium, signaling antar-tab): gabung ±0.8 s; posisi klien = host (< 0.002 u); koreksi prediksi: f32 → 7 per
    5 s gerak menempel rak, f64 → 1 per 8 s; dengan `?netlag=55&netjitter=15&netloss=2` (ping ±120 ms) 0 koreksi; tembak target strafe
    12 u: kena 98% dengan lag compensation vs 86% tanpa; keep-alive: rAF host dimatikan → tetap 59 tick/s & 19.9 snapshot/s.
    Perbaikan ping: 30 Hz; jeda interpolasi 56–74 ms (jaringan lokal) / 88–107 ms (ping ±140, jitter 15, hilang 2%) — dulu tetap 117 ms;
    hitmarker prediksi ≤ 1 ms setelah tembakan, 8–9 dari 9 kena terprediksi, 0 ganda; mode hemat upload → 14 Hz lalu kembali 29–30 Hz.
    Supabase asli (project milik pengguna; URL + publishable key di `.env.local`, di-.gitignore — jangan ditulis ke file yang di-commit):
    room siap ±2.1 s (termasuk memuat chunk Supabase), gabung ±1.9 s, WebRTC tersambung, 20 snapshot/s, "Host menutup room." sampai.
    Belum diuji: dua perangkat/jaringan berbeda (NAT sungguhan), 3+ pemain, TURN; deploy Vercel (env harus diisi sebelum build).
  - Keep-alive Supabase (permintaan pengguna): `api/keepalive.js` (Vercel Function, Node, `export default (req, res)`) dipanggil Vercel Cron
    `vercel.json` "0 3 * * *" (Hobby: maks sekali sehari) → GET `/rest/v1/keepalive?select=id&limit=1` dengan header `apikey` saja
    (publishable key bukan JWT). Tabel dari `supabase/keepalive.sql` (1 baris, RLS select anon) — dijalankan pengguna di SQL Editor.
    Alasan: paket gratis dijeda setelah ±7 hari tanpa aktivitas DATABASE; signaling Realtime tidak dihitung. CRON_SECRET opsional.
  - Input: keydown di kolom teks (input non-range / textarea) tidak dicegah & tidak jadi input game (Spasi bisa diketik).
  - Ketahanan sesi (laporan pengguna 2026-11-25: game ke-7 Eliminasi, pengguna = HOST, "halaman ke-refresh sendiri" & SEMUA pemain
    terlempar bersamaan = halaman host berakhir). Penelusuran: log Windows host (System 4101, Application 1000–1002, DxgKrnl/Intel
    Graphics, WER, Crashpad Chrome/Edge) bersih selama sesi; 4101 teman kosong; uji 8 match offline + 7 match online berturut-turut →
    memori stabil (DeathFx = pool per id entitas, maks 70 body — bukan kebocoran). Sebab pasti tak terbukti; dua jalur yang kini ditutup:
    (a) F5/Ctrl+R tidak dicegah (Ctrl+R = kelingking melorot dari Shift/sprint ke Ctrl saat R/reload), (b) `webglcontextrestored` →
    `location.reload()` (Engine). Perbaikan:
    - `Game.unloadGuarded` → `beforeunload` (dialog bawaan "Yakin keluar?") saat match berjalan (bukan RESULTS) atau room online (host
      dengan teman / klien); tidak untuk `autoTest` & muat ulang disengaja (`allowUnload`: ganti preset, tombol grafis).
    - Input: saat mouse terkunci → preventDefault F1/F5/F6/F7/F10 + semua kombinasi Ctrl/⌘/Alt (`reloadCombo` dicatat ke kotak hitam);
      Ctrl+W/T/N tak bisa dicegah Chrome → tertangkap dialog beforeunload.
    - Grafis: konteks pulih → `Engine.onContextRestored` (bukan reload; three.js membangun ulang state GL di listener-nya yang terpasang
      lebih dulu) → `Game.onGfxRestored`: `recaptureEnvironment` (peta lingkungan = render target GPU, ditangkap ulang tanpa karakter &
      balok tubuh) + `applyVisual` (warmup) + `GpuTimer.restore`. Selama hilang: simulasi jalan, layar `#gfx-recover`; > `XCFG.gfx.recoverWaitS`
      (10 s) → tombol "Muat ulang halaman" + `exitLock()` (pointer lock membuat klik tidak sampai ke tombol — terukur di browser).
    - Kotak hitam `src/core/BlackBox.ts`: sessionStorage `studwarfare.blackbox.v1` (+ `.prev.v1` sampai ditutup) — bertahan saat refresh,
      hilang saat tab ditutup; localStorage tetap khusus settings. Maks 80 entri: boot (versi bundle index-HASH, preset, GPU, UA), match
      mulai/selesai/hasil/main lagi, room, status koneksi WebRTC (`Peer` connectionState), teman keluar, koneksi ke host (klien), host
      mengakhiri, grafis hilang/pulih, pintasan dicegah, dialog keluar halaman, tab tersembunyi, error JS/promise, perf tiap 60 s (fps,
      memori JS, geometri/tekstur, teman). `endSummary` (murni, diuji) → banner di menu utama ("Sesi sebelumnya berakhir tidak normal" +
      sebab: di-refresh/ditutup, crash/memori, grafis tak pulih, muat ulang game) + "Salin laporan" (clipboard; gagal → textarea);
      tombol kecil "Salin laporan teknis" selalu ada.
    - Terukur (Chromium headless + Iris Xe asli, skrip lokal): konteks hilang ±1.5–2 s lalu pulih di tengah Eliminasi MEDIUM & HIGH →
      tanpa muat ulang, waktu game jalan terus, render lanjut, peta lingkungan baru, 0 error konsol; host online kehilangan konteks →
      teman tetap tersambung & match lanjut; refresh di tengah match → dialog, Batal → tetap main, diterima → banner sebab + laporan
      tersalin; refresh di menu → tanpa dialog; konteks tak pulih → tombol tampil 10 s, klik mouse mentah → muat ulang → banner
      "grafis tidak pulih". Tests: tests/blackbox.test.ts, tests/input.test.ts (pintasan saat terkunci / di menu, label).
  - Pindah host & AFK (permintaan pengguna 2026-11-25: "kalau gue sebagai host tiba-tiba keluar, langsung otomatis pindah host"; disetujui
    "gas kerjain semua": wake lock, AFK → bot, serahkan host manual, pindah host otomatis + bergabung ulang + gabung balik). Angka di XCFG.net
    (saveEvery…claimEvery, afkAfter, silentAfk, stallShow, ticketTtl, lonelyAfter).
    - Murni (tests/migration.test.ts): `net/Migration.ts` — `makePlan` (teman tersambung, ping terkecil dulu, belum terukur terakhir, seri →
      urutan room), `parsePlan`, `migrationTimes(plan, me, handover)` → rank / promoteAt (= rejoinWait (0 bila serah-terima) + rank ×
      migrateStep) / giveUpAt (≥ migrateMax, tiap anggota kebagian giliran), `MatchSave` (v, state, ronde, waktu, hitung mundur, skor,
      pemenang, entitas: hidup/HP/respawnT/protectT/posisi/yaw/pitch/loadout/isi/cadangan/mode/granat/10 statistik/streak/varian) +
      `parseSave` (validasi & batas: data teman tidak dipercaya). `Session.claimBeats/parseClaim`, `net/Ticket.parseTicket`.
    - Host: cadangan `{t:'save'}` tiap saveEvery (1 s, HostRep.afterStep, `net/Resume.captureSave`) + rencana `{t:'plan', code: nextCode,
      order}` tiap planEvery (5 s) & saat room berubah. Kode room BARU dibuat host sejak createRoom (`nextCode`) — kode lama tidak dipakai
      ulang agar host lama yang ternyata masih hidup tidak bentrok.
    - Klien mendeteksi host hilang: kanal tertutup (instan) atau diam > hostSilence (5 s; ICE baru menyatakan gagal ±30 s; > stallShow 2 s
      → overlay "Koneksi ke host tersendat"). `Game.migrate()`: (1) bukan serah-terima → coba host LAMA dulu (rejoinWait 3 s; mungkin hanya
      koneksi kita yang putus) → (2) gabung ke `plan.code` sampai giliran → (3) giliran tiba → `promote()`: salinan lobby (kode baru, kita
      host, pemain lain tetap tercatat), `openHost(code, claim)`, `play(…, {...netStart, resume: save})` (cadangan = cadangan host terakhir
      + snapshot TERBARU yang diterima (`ClientRep.latestState`) — serah-terima memakai cadangan dari pesan handover). Naik jadi host HANYA
      bila percobaan terakhir sampai ke kanal signaling (`JoinFail` dibedakan: 'failed' = signaling tak tersambung = internet KITA,
      'notfound' = tidak ada host, 'timeout' = host menjawab tapi WebRTC gagal → host ada, jangan bikin tandingan) & `navigator.onLine`;
      internet kita putus → bergantian coba host lama / kode baru sampai giveUpAt, lalu layar Main Bareng + tiket.
    - Di layar room (belum main): `promote` membuang pemain yang tidak ada di rencana (termasuk host lama) → tidak ada "pemain hantu";
      host room yang semua temannya terputus (bukan keluar) → pesan kode room baru (ditunda setTimeout 0: NetHost menggambar ulang room
      lewat onLobbyChanged tepat setelah onPeerLeft). Host baru memakai kesulitan ROOM untuk bot match lanjutan (`settings.difficulty`).
    - `NetClient.join`: hello diulang tiap helloEvery (1 s) selama belum dijawab; batas sambung dihitung ulang sejak host menjawab
      (timeoutSec − helloSec, migrasi: joinConnect 5 s). Dua pengganti naik bersamaan (rencana berbeda / host baru lambat) → host hasil
      pindah host menyiarkan klaim `'host'` {pid, rank, peers} di signaling tiap claimEvery (3 s) + saat dibuka; kalah (`claimBeats`: teman
      tersambung lebih banyak → rank lebih kecil → pid) → `yieldHost`: serah-terima teman-temannya ke pemenang, lalu ikut migrate
      (handover). Terukur: dua host di 3.20 s → satu host 3.74 s.
    - Bergabung ulang: hello/join membawa `rejoin: pid` → host menerima bila `canRejoin` (pid ada di lobby, bukan lokal/simulasi) + bukti tab sah (`rejoinVerdict`, sejak QA #2 2026-12-02) — juga di
      tengah match / room penuh, dan walau koneksi lama pid itu masih tampak hidup (dibuang tanpa "teman keluar"). Di tengah match pemain
      yang terputus TETAP di lobby (kecuali 'leave' sengaja); `prune()` saat kembali ke room / Mulai. Host → 'start' + `resume:
      captureSave()` ke dia (`onPeerRejoined`; `CommandQueue.restart()` karena seq mulai dari 1). `parseStart` memvalidasi `resume`.
      `MatchManager.resume`, `SpawnSystem.restore` (tanpa event spawn/isi ulang/perlindungan), `applySaveEntities`.
    - AFK pemain remote (`RemoteHuman.afk`: 'client' lapor sendiri / 'silent' tanpa perintah ≥ silentAfk / 'gone' terputus / 'connecting'
      menunggu perintah pertama): TacticalBot memegang entitasnya, perintah yang masuk dibuang tapi tetap di-ack, tembakan bot tidak di-rewind,
      ping −1. AFK lokal (`Game.updateAfk`: pause / tab tersembunyi / jendela tanpa fokus ≥ afkAfter 10 s di match online; `awayTest` uji):
      klien → act 'afk'; host → TacticalBot di `ctx.player` (kamera mengikuti yaw/pitch bot, playerWeapon dilewati). Status AFK terbawa
      saat match dilanjutkan.
    - Serahkan host (pause host online, klik dua kali): `NetHost.handover(plan, save, start)` → 'handover' lalu tutup 400 ms → penerima
      promoteAt 0, yang lain menyusul. Host lama → layar Main Bareng dengan kode baru + `rejoinHint` (Gabung = pid lama → slotnya).
    - Gabung balik: host yang semua temannya terputus sekaligus di tengah match (internet kita sempat putus) → pause "Gabung ke host baru"
      (`nextCode`); naik jadi host tapi tak ada yang menyusul ≥ lonelyAfter → toast + "Gabung ke host lama" (`promotedFrom`). Gagal →
      room dibuka lagi & `HostRep.rebind`. Di layar room: semua terputus → pesan kode room baru.
    - Tiket kembali ke match (`net/Ticket.ts`, sessionStorage `studwarfare.rejoin.v1`, ttl 15 menit; localStorage tetap khusus settings):
      klien = kode host (+ kode rencana), host = nextCode (hanya bila ada teman). Menu utama → kartu "Kembali ke match" → `useTicket`
      (gabung dengan pid lama). Dihapus saat keluar room dengan sengaja / dipakai / buat room baru.
    - Wake lock (`navigator.wakeLock`, 'screen') selama match online / room online, diminta ulang saat tab terlihat lagi.
    - Kotak hitam: pindah-host, serah-host, afk, teman-kembali, match-lanjut, kembali-ke-match, wake-lock; teks sebab "host di-refresh"
      kini "teman-teman dipindah ke host baru".
    - Terukur (Chromium headless, signaling antar-tab, host + 2 teman): halaman host ditutup → host baru 3.22 s (TDM; ronde/skor/waktu/
      statistik utuh, id entitas sama, host lama [bot]{gone}); internet host putus (Eliminasi) → 9.0–9.6 s, host lama "Gabung ke host baru"
      0.32–0.34 s ke slotnya; koneksi teman mati diam-diam → sambung ulang otomatis 6.1 s; AFK teman/host → bot ±10 s, kembali instan;
      serah-terima 0.56 s, host lama gabung lagi ke slotnya; host di-refresh → kartu → kembali 0.44 s setelah klik; teman di-refresh → 0.44 s;
      host diam 3.2 s → overlay tampil lalu hilang tanpa pindah host; gabung balik ke kode kosong → gagal 5 s, room dibuka lagi +
      `HostRep.rebind`, match jalan terus; layar room: host ditutup → host room baru 3.14 s tanpa pemain hantu, internet host room putus →
      8.0 s + pesan kode di host lama; host AFK: kamera tertinggal 1 frame dari bot (median 0.1°, maks 2.2°); 0 error konsol.
      Skrip uji lokal (scratchpad, bisa hilang): pw/migrate.js, migrate2.js, migrate3.js, migrate4.js. Supabase asli teruji di situs live
      (3 halaman, 1 perangkat: halaman host ditutup → host baru 3.17 s, teman menyusul 3.71 s, serah-terima 0.55 s). Belum diuji: dua
      perangkat/jaringan berbeda (NAT).

  - Chat teks tim & semua (permintaan pengguna 2026-11-25; TAHAP 1 dari "chat + voice"): logika murni `game/Chat.ts` (cleanChatText —
    karakter kontrol/lebar-nol/pembalik arah dibuang lewat RENTANG KODE angka hex (jangan menulis escape unicode backslash-u lewat alat
    penulis file: berubah jadi karakter asli & bisa memecah regex), maks XCFG.chat.maxLen; RateLimit token bucket; chatAllowed/chatReaches;
    parseChat; BotChatGate + botCalloutText; QUICK 6 pesan), tampilan `ui/Chat.ts` (ChatUI: feed HUD kiri bawah di atas HP + kotak ketik +
    menu pesan cepat; SATU panel chat tetap yang dipasang ulang di room/hasil/pause — fokus dipulihkan Menus.refreshRoom lewat
    data-a="chatin"; teks selalu textContent). Tombol (Bindings): chatAll Y, chatTeam U, quickChat H (aksi baru otomatis dapat tombol
    bila bebas; Input.consume agar angka di menu pesan cepat tidak mengganti senjata). Saat mengetik: `control` & senjata nonaktif,
    mouse-look tetap; Esc → Chrome melepas kunci mouse → layar "klik untuk lanjut" (bukan menu pause, `chatEscAt`). Jaringan: klien
    `act {a:'chat', scope, text, quick}` → host `hostChat` (validasi, batas laju per pid, allTalk) → `routeChat` ke penerima (tim = tim
    pengirim: entitas di match / slot lobby) `{t:'chat', …}`; ditolak → `{t:'chatno', reason}`. Setelan room `allTalk` (bawaan on; off =
    chat & voice SEMUA dimatikan selama match, tim tetap). Callout bot: `BotDirector.onCallout` (setelah jeda bicara) → chat tim bila ada
    manusia di tim itu (BotChatGate: 1/tim/6 s, area sama 15 s; Pengaturan `chatBots`). Bisukan per pid (memori; juga untuk voice nanti)
    di room & menu pause. Riwayat/bisukan direset saat buat/gabung/keluar room (bukan saat pindah host). Terukur (browser): routing
    tim/semua benar di room & match, bisukan, ketikan bertahan saat room digambar ulang, allTalk off menolak Y & klien nakal, anti-spam
    3 dari 7 sampai, HTML tidak tereksekusi, callout bot di host & klien, 0 error; tes online lama tetap lulus. Catatan: karakter diam dulu
    bisa tergeser bot setim yang menabraknya (perilaku tabrakan, bukan chat) — sejak 2026-11-27 rekan setim saling tembus.
  - Voice chat (TAHAP 2; keputusan pengguna 2026-11-25): push-to-talk T = tim, Z = semua (musuh yang dekat ikut dengar); di match
    KEDUANYA berdasarkan jarak karakter (jelas sampai XCFG.voice.near 12 u → (1 − x)^2 & lowpass 12 kHz → 900 Hz → hilang di 95% diagonal
    batas map = ujung ke ujung; arah 3D HRTF; terhalang dinding ×0.55 & cutoff ×0.45, cek LOS tiap 0.2 s); di room/layar hasil jelas penuh;
    pemain mati: T jelas ke tim, Z mati; allTalk off = Z mati saat match. ARSITEKTUR (menyimpang dari rencana mesh, alasan: NAT &
    keandalan): mic → `audio/VoiceCapture` (getUserMedia + echo/noise/AGC, MediaStreamTrackProcessor, WebCodecs AudioEncoder Opus 24 kbps,
    hanya selama tombol ditahan) → paket biner MSG.VOICE (protocol.ts encodeVoiceUp/Down, VOICE_MAX 400 B) lewat kanal UNRELIABLE koneksi
    game → host `game/Voice.ts` VoiceSystem.route: diteruskan hanya ke penerima yang berhak (`VoiceRules.voiceSendsTo`; anti-banjir maxRate
    60 paket/s per pemain; host tidak mengode ulang) → `audio/VoicePlayer` per pembicara (AudioDecoder → AudioBuffer dijadwalkan, jitter
    60 ms, antrean maks 350 ms, lowpass → gain → panner rolloff 0) → bus voice `SpatialSynthAudio.voiceOut()` ke master (ikut volume
    master, kompresor & efek telinga berdenging). Tanpa koneksi tambahan: bisa main bareng = bisa saling dengar; ikut pindah host.
    Biaya: upload host ±45 kbps per pendengar per pembicara. Pemain = pid ('p12' → nomor 12 di paket). Bisukan = set bisukan chat;
    Pengaturan → Audio: `voice` (on/off) + `volVoice`. UI: baris voice di room/pause (tombol "Aktifkan mic", status/izin), ikon 🎙 di baris
    pemain room (Menus.updateTalking ±10 Hz), HUD `.vtalk` = kita + teman SETIM yang terdengar (nama musuh tidak ditampilkan). Butuh Chrome/
    Edge (MediaStreamTrackProcessor; lainnya → pesan "belum mendukung"). Terukur (Chromium + mic palsu, host + 2 teman): T hanya setim,
    Z semua, bisukan 0 potongan, jarak 8/48/83 u → gain sesuai rumus (×dinding), allTalk off menolak Z + pesan, 0 error. Belum diuji
    dengan mic sungguhan & dua perangkat (gema bila pakai speaker: push-to-talk + AEC browser; sarankan headset).
  - Pratinjau karakter di Loadout (permintaan pengguna 2026-11-25): `ui/CharPreview.ts` — kanvas + WebGLRenderer kecil tersendiri
    (alpha, ACES + eksposur game, lingkungan RoomEnvironment untuk senjata PBR, cahaya studio) dengan BlockyCharacter asli per tim
    (Pria/Wanita = setVariant, seketika) memegang senjata + optik pilihan (weaponModel/createOpticMesh), pose low-ready, berputar pelan
    0.4 rad/s, seret untuk memutar; dirender hanya selama Loadout tampil (berhenti saat elemen lepas dari DOM). Layout Loadout 2 kolom
    (pratinjau 250 px + grid senjata; bertumpuk ≤ 760 px), toggle "Lihat pakaian" Biru/Merah (bawaan = tim kita, MenuApi.myTeam).
- Multi-map & Steel Yard (permintaan pengguna: map kedua "Steel Yard" — halaman kontainer di gurun, "detail dan lengkap"; dikerjakan
  bertahap: F1 fondasi → C1 denah/nav/test, C2 visual, C3 UI/online → I1 integrasi & uji browser):
  - Kontrak `src/world/maps/types.ts`: `MapDef` (id, name, desc, bounds, boxes, stairs, spawnSlots, nav: NavTemplate, lanes: LaneDef[],
    surfaceAt, zoneName, practice, menuCam, envProbe, atmosphere, props? (buku — hanya BH), build()) + `BuiltMap` (group, sun, hemi, light,
    shelves, dust, shafts, triangles, colliders, dispose()). `registry.ts` (MAPS, MAP_IDS urut menu, mapInfo, isMapId, DEFAULT_MAP,
    setCurrentMap) · `current.ts` (modul daun currentMap()) · `brickhall.ts` (template nav BH dipindah dari NavGraph, lane = XCFG.bots.lanes,
    latihan/menuCam/envProbe/atmosphere) · `shared.ts` (addBoxColliders, cuboidCollider, removeColliders, disposeTree, rotYQuat).
  - Konsumen `currentMap()`: surfaceAt (Ballistics, GrenadeK400, Physics.surfaceBelow), boxes (TacticalBot drop, Minimap, LightBake),
    spawnSlots (SpawnSystem: indeks [...upper, ...ground], lantai kosong dilewati), zoneName/stairs (Minimap), nav (`new NavGraph(def.nav)`,
    NavNode.level = number), lanes (BotDirector: Lane = id string, tak dikenal → jalur pertama), practice/menuCam/envProbe/atmosphere (Game).
  - `Box.rotY` (radian, putar di pusat balok): collider Rapier, MeshBuckets.addBox (UV ikut sumbu lokal), LightBake (OBB ke grid), Minimap.
    BH tidak memakainya. LightBake `BakeSource` mode indoor (BH identik bit-per-bit) / outdoor (langit dari keterbukaan + pantul permukaan
    yang kena matahari).
  - Permukaan `'sand' | 'metal'` (EventBus SurfaceMaterial): langkah (Recipes), warna tumbukan (world/surfaces.ts — Ballistics & NetMatch),
    pantulan granat; jaringan `grenade:bounce` = 3 bit material | kecepatan×2 (5 bit). Langkah boneka remote (NetMatch) kini
    `physics.surfaceBelow` (dulu selalu 'tile').
  - Game: `loadMap(id, force)` SINKRON (bersihkan granat/senjata dibuang/vfx/debris → props.dispose → map.dispose (mesh, collider, lampu,
    tekstur) → setCurrentMap → latar/kabut dari atmosphere → build → Props → world.step → peta lingkungan di envProbe (luar ruang far 2000)
    → NavGraph + validate → minimap.setMap → debugPanel.buildNav → applyVisual/warmup); `prepareMap` (layar "Memuat map…" + afterPaint, token
    membatalkan yang lama); `selectMap(choice)` (simpan settings.map, hapus override ?map=); `defaultMapId()` = ?map= ?? pickMap(settings.map);
    `play(mode, roster, net, mapId?)` (offline: map lain → overlay + muat, kunci mouse diminta selagi masih gestur klik; online: mapId ??
    map aktif, dimuat sinkron); Main Lagi / Ulangi = map yang sama. Boot memuat settings.map (bawaan brickhall); `?map=` untuk uji.
  - UI/online (C3): `Lobby` MapChoice ('brickhall'|'steelyard'|'random'), pickMap, RoomSettings.map (hanya host; setSettings menolak patch
    yang berisi kunci/nilai tak dikenal secara utuh; fromState memvalidasi map/kode room/id pemain /^p\d+$/ unik). `NetStart.map`
    (parseStart: hilang/'random'/tak dikenal → brickhall). Acak diundi host; host memuat map (overlay) → cek ulang room → start{map} →
    play. Klien: preload map pilihan host saat lobby berubah (`preloadRoomMap`); 'start' dengan map lain → overlay + pesan host diantre
    (`netHold`) → play → antrean diputar. Menus: Atur Match bagian MAP (3 kartu: denah kanvas `ui/MapThumb.ts` — Biru kiri/Merah kanan,
    fakta "Luar ruang · 1 lantai · 30 × 40 m"), kartu kecil di Setelan host room, hasil "Steel Yard · Team Deathmatch", banner hitung mundur
    nama map + mode, label tombol Latihan = `MenuApi.mapChoice()` (?map= ?? settings.map).
  - Steel Yard `src/world/maps/steelyard/`: `index.ts` (MapDef); `layout.ts` (C1: data kuadran SW/sumbu → cermin `mirrorPose` (cermin X:
    rotY → π − θ, Z: −θ, XZ: π + θ — pintu kontainer & moncong mobil ikut terbalik benar), `deriveBoxes` murni → SY_BOXES, SY_DIMS satu
    sumber dimensi (visual CDIM/PDIM = SY_DIMS), SY_SPAWNS 10/tim lantai 'ground' (5 per sudut; 'upper' kosong), syZoneName, sySurfaceAt,
    SY_PRACTICE, SY_MENU_CAM, SY_ENV_PROBE); `nav.ts` (template 30 node → 104 node / 134 edge, 68 cover; lane sayap .30 / dalam .25 /
    tengah .25 / apit .20 = XCFG.bots.lanesSteelYard; sisi W/E = sisi bot); `build.ts` + `visual/` (C2: geo.ts bucket per material berkoordinat dunia,
    textures.ts kanvas, materials.ts SATU shader uber (uSyMode 0 biasa / 1 mask cat-karat-debu / 2 tanah) → 2 program, containers.ts,
    props.ts, fence.ts, ground.ts (tekstur makro dilukis dari denah, tanah luar sampai cakrawala + bukit pasir, genangan), sky.ts (1 draw
    call: gradien, matahari, awan, 3 lapis gunung + mesa bertingkat, tanah jauh berkabut), backdrop.ts (tumpukan kontainer, gantry crane,
    gudang seng, tiang lampu; BACKDROP_SEED), dust.ts).
  - Denah: 84 × 112 u, pagar 9 u (14 bentang: terpal kendur, PAGAR_W1 & PAGAR_E4 panel seng). 30 entri kontainer = 32 kontainer
    (8 × 10 ft, 22 × 20 ft, 2 × 40 ft; 8 terbuka, 8 miring, Menara 2 × 2 tumpuk 2 = 14.4 u), 82 prop (4 sedan, 24 drum, 16 tumpukan peti,
    …), 12 genangan. Spawn: Biru sudut SW/SE, Merah NW/NE, di balik GERBANG miring (rotY −0.18), 2 jalan keluar per sudut, 0 garis pandang
    slot ↔ slot musuh. Garis tengah hanya bisa diseberangi di 4 titik (Pos Jaga W/E, samping Menara W/E). Tinggi pelindung patuh §4.4:
    palet 0.4, tumpukan palet 2.0, barrier 2.2, drum 2.4, spool 2.6, peti 2.8 / 5.6, mobil 4.2, kontainer 7.2 / 14.4.
  - Visual: matahari sore TEPAT dari Barat (z = 0) elevasi ±40° (simetris cermin Z), matahari ×0.82, hemi 0.72×, IBL difus ×0.5, kabut
    0xa39a88 / 0.0025; bayangan kontainer/palet/peti/pagar seng lewat balok PROXY (colorWrite false, depthFunc Never) — mesh detail tidak
    melempar bayangan; LOW: bayangan matahari benda area main + pagar dilukis ke tekstur tanah (latar luar pagar tidak, sama dengan MEDIUM+).
    Tekstur kanvas di-cache sisi CPU antar-muat (±12 MB), memori GPU tetap dilepas.
  - Perbaikan I1: (1) garis lurus potong far 300 u di cakrawala (kamera menu/tempat tinggi) → tanah luar dilebur ke rumus "tanah jauh"
    langit antara kedalaman 234…291 u (uniform uSyFade di shader uber, `setFarFade`); (2) bloom HIGH+ per map `Atmosphere.bloom` +
    `PostFX.setBloomTuning` — SY ambang 1.6 (BH tetap XCFG 0.85): langit siang ±0.8–1.2 linear membuat seluruh langit berpendar jadi
    kabut putih; (3) genangan PBR 0x2a2620 (dasar cokelat membuat pantulan ungu); (4) collider latar padat di luar pagar (tumpukan
    kontainer + gudang sampai lis atap, `Foot.col`, tidak masuk SY_BOXES) + sySurfaceAt luar pagar y > 0.1 = 'metal' → peluru/granat
    yang lewat di atas pagar berhenti & memercik; (5) data contoh `syShowcase` C2 dihapus; (6) panel debug Stress Test & spawn dummy
    khusus Brick Hall (koordinat BH); (7) label Latihan & kartu terpilih mengikuti ?map=.
  - Terukur (Playwright, Iris Xe, 1717×965 CSS, MEDIUM): BH vs HEAD — frame menu beku (menuT 1.234, ctx.time 12.5) hash PNG SAMA di
    MEDIUM/HIGH/LOW (draw 30/46/19, segitiga 152 224/152 752/78 046), collider 256, nav 192; BH TDM 40 s: 0 macet, draw maks 131 (HEAD 135).
    SY TDM (bot Normal): frame median 11.1 ms (vsync 90 Hz, p95 11.3), GPU p50 6.3 / p90 6.4 ms, draw rata 99–102 / maks 116–123, segitiga
    maks 135k; 60 s: 16 kill, median jarak kill 15.5 u (p90 25, maks 41), 0 bot macet (> 5 s diam saat PATROL/INVESTIGATE), 0 keluar map,
    9/9 bot bergerak. LOW 11.1 ms (GPU 4.4), HIGH 11.1 ms (GPU 7.2, resolusi 0.9, draw ≤ 205), ULTRA 22 ms (GPU 22.5, resolusi 0.6).
    Muat SY 747 ms saat boot (tekstur pertama ±190 ms, bake medan ±200 ms), ganti map 495–650 ms; ganti BH ↔ SY 5× tanpa reload: collider
    179 ↔ 400, body 0 ↔ 144, geometri 51 ↔ 53, tekstur 24 ↔ 19, program 51 ↔ 64 stabil, 0 error. Eliminasi SY: 1 ronde selesai ±65 s.
    Latihan SY: 12 dummy di tanah (2 bergerak), 16–76 u dari spawn. Online 2 jendela: host pilih SY → klien preload; Mulai → keduanya SY,
    posisi sendiri klien = host (0.000 u), boneka median 0.35 u (interp 61 ms, 30 Hz); klien di BH saat 'start' SY → overlay, 11 pesan
    diantre, main ±0.56 s kemudian, posisi cocok. Garis pandang (C1, Rapier, mata 4.4): 9.5% pasangan terlihat, > 60 u 0.26%, median 14.5 u.
  - Perbaikan review (X1):
    - Ganti map gagal di tengah (WebGL hilang/kehabisan memori): `Game.loadedId` = map yang BENAR-BENAR terbangun (diisi di akhir loadMap,
      null sejak mulai membongkar); `mapId` getter = loadedId (null setelah gagal) → play/prepareMap/startRoom/startNetClient/preload
      memuat ulang, bukan main di map tanpa collider (ctx.map tidak di-null-kan; dispose aman diulang). prepareMap menangkap error → false
      (dulu janji menggantung → Mulai room online macet); playAfterLoad gagal → exitLock + menu utama. buildSteelYard membuat collider
      PALING AKHIR (gagal di kanvas/bake tidak meninggalkan collider yatim). Diuji di browser (build disuntik gagal → prepareMap false,
      mapId null, coba lagi memuat; play gagal → menu, play berikutnya memuat & mulai; collider 400 ↔ 227 stabil).
    - Antrean pesan klien selama memuat map = `net/HoldQueue.ts` (murni, diuji): release → mulai match lalu putar antrean lewat run()
      (pesan 'start' kedua di antrean ikut menahan sisa pesan); cancel saat keluar room / putus. Online 2 jendela: 11 pesan ditahan → SY.
    - Pantulan granat: `MapDef.contactSurface` (SY true) → `GrenadeK400.bounceMaterial` raycast pendek dari pusat searah impuls benturan
      ((v_lama + g·dt) − v_baru) → material di titik kontak (dinding kontainer/mobil = metal; dulu 'sand' karena pusat ≥ 0.25 u dari dinding).
      Brick Hall tanpa flag → tetap pusat granat (identik).
    - Jalur bot: `LaneDef.route(own, x?)` — SY: sisi W/E = sisi bot (spawn di sudut; dulu diundi → ±55 u sia-sia lewat halaman sendiri),
      BH mengabaikan x (undian & urutan Math.random sama, diuji). 'dalam' kini lewat gang Pos Jaga (C_WING): penyeberangan garis tengah
      C_WING .55 / C_TOWER .45 (dulu .30 / .70; terukur 45 s: 9 / 8 penyeberangan).
    - Collider = visual: kabin mobil 3 tingkat (2.31/2.9/3.8/4.2, batas di luar pita §4.4; galat ≤ 0.35 u, dulu 1.26 u di depan kaca;
      profil `SY_DIMS.carCabin` dipakai visual juga), barrier = kaki ±0.61 (0–0.8) + badan ±0.35 (0–2.2) (profil `SY_DIMS.jersey`), spool =
      2 kotak (bintang 8 di dalam piringan) + visual selalu berlilit kabel (spool kosong dulu tembus pandang), kontainer terbuka + 4 tiang
      sudut (`SY_DIMS.container.post` 0.42) & daun pintu = setengah lebar − tiang (dulu 0.43 u lebih panjang). Tumpukan terpal: VISUAL kini
      mengisi tapak collider 4.4 × 3.4 × 2.6 (puncak 2.3–2.6, juntaian tegak, kelim 0.3 u di luar; dulu gundukan kecil) + salinan Merah =
      cermin persis Biru (`layout.mirrorInfo`: benih id dasar + balik Z lokal). Collider SY 179 → 227.
    - Serpihan papan: jari-jari 2.45 u & pagar ikut dicek (tidak menembus dinding tipis/pagar). Test baru: steelyard (collider ↔ visual,
      jalur dari sudut, pantulan granat Rapier, syColliders dilepas tuntas), maps (Props.dispose, laneRoute x), net (HoldQueue).
    - Tidak diubah: probe pantulan [0, 9.5, −18] (kosmetik; memindah mengubah IBL seluruh map).
  - Revisi "terlalu rapat" (laporan pengguna 2026-11-25: sesak saat berlari): dibuang SEKAT, PEMBATAS, PETI_TG, PETI_GT, DRUM_SY/TG/GS/PG,
    BAN_HM (masing-masing 4 salinan cermin); PETI_PG dipertahankan (satu-satunya jenis 'crate'). Terukur (grid 0.5 u, kapsul 0.8):
    area pijak yang < 2 u dari halangan 50.5% → 33.9%, jarak bebas median 1.98 → 2.55 u, area pijak 49 → 61%; garis pandang mata
    terlihat 10.5 → 22.9% (> 60 u 3.5%, median 24.9 u ≈ BH), spawn↔spawn 0 (Rapier, test); pelindung ≥ 2 u terjauh 8.9 u (test < 9.5,
    dulu < 7); kontainer 34 → 22; segitiga 135k → 113k; bot TDM 40 s: 15 kill, 0 macet, 0 keluar map. JANGAN buang TENGAH/SISI juga
    (> 60 u naik ke 9–12% → koridor sniper).
  - Collider = visual (2026-12-01, lanjutan sapuan "lapisan bening" Candi Arunika; skrip lokal pw/map_depth.js steelyard 4 + pw/depth_agg.js
    → 410 tampilan bertanda, dipilah per objek). Diperbaiki: (1) daun pintu kontainer terbuka collider 0…7.2 padahal daun visual
    `SY_DIMS.container.leaf` 0.42 … H − 0.62 (strip tak terlihat di bawah & atas daun) → data balok ikut leaf; (2) mobil: badan balok
    0…2.31 (kolong 0.6 & lengkung roda tertutup, "bibir" ±0.3 u di atas kap & bagasi) → `layout.syPropHulls` (dipasang build.syColliders;
    BALOK DATA propBoxes tetap untuk nav, bake, radar, pita cover): irisan tegak cembung dari `carProfile()` (SATU sumber dengan ekstrusi
    visual, 7 titik lengkung per roda), bemper, lampu depan/belakang & gril (`SY_DIMS.carLamp`), spion, kabin trapesium persis, 4 roda;
    kemiringan acak badan (roll/pitch) & kempes per roda DITIRU dari urutan rng visual car() (benih hashStr(id): 3 cat + uOff, roll,
    pitch, 8 kaca/lampu, lalu roda x +,− × sisi +,−); (3) spool: bintang balok (ujung menonjol dari lilitan) → 2 piringan + inti kabel
    (fase & jari-jari lilitan dari rng visual); (4) drum & ban: kotak "0.85 × Ø" yang sudutnya MENONJOL 0.2 × jari-jari → prisma n-gon;
    ban = cincin 14 ruas + pasir di dasar lubang (prisma pejal menutup lubang); (5) visual ban: cincin atas & pasir dulu fase 0 sementara
    dinding fase acak → retak tipis tembus pandang → fase sama. Aturan: properti bulat/miring baru → tambahkan ke syPropHulls & UBAH
    angka hanya di SY_DIMS / carProfile; rng visual car()/spool()/tire() diubah → hull ikut (test gagal bila tidak sinkron).
    Dibiarkan (kosmetik / batas luar): dinding kontainer bergelombang ±0.3 u di dalam muka collider, celah papan palet ±0.2 u, tali di
    atas panel pagar keliling (collider pagar 9 u), collider latar di luar pagar. Collider game 191 → 351 (hull). Dijaga
    tests/steelyardShapes.test.ts (dunia = syColliders: sinar 4 sisi + atas per prop dua arah — tembok tak terlihat ≤ 0.12 / 0.1 u &
    bagian terlihat tembus ≤ 0.15 u —, kolong mobil, daun pintu, garis pandang spawn ↔ spawn musuh = 0 termasuk kaki 0.3 di kolong;
    kontrol negatif 12/12, skrip lokal negctl_sy.py). Belum dicek ulang di browser (dev server mati karena memori saat itu).
  - Catatan/sisa: Denyut perlindungan spawn (emissive 0.5) tampak putih di bawah
    matahari. Game.captureEnvironment mengompilasi tiap program 2× (varian render target + layar) — ±ratusan ms saat muat, semua map.
    loadMap dua kali berturut-turut TANPA frame di antaranya → peringatan WebGL "Program object expected" (alur normal selalu ada frame).

- Ekspansi senjata (permintaan pengguna 2026-11-25; dokumen "Weapon Expansion Spec" buatan pengguna — IDE TAMBAHAN SENJATA/, lokal saja,
  jangan di-commit; disetujui "gas kerjakan semua": batch 1–3 + keputusan tombol/pisau/bot di bawah). Bukan GDD: angka di
  `src/config/weaponsExtra.ts` (X_WEAPONS, MELEES); 10 AR GDD di weaponsData.ts tetap verbatim (WEAPONS = GDD_AR + X_WEAPONS).
  - 30 senjata tambahan: SMG 6 (MP5, Vector, P90, UMP45, MP7, UZI), shotgun 5 (M870, SPAS-12, Benelli M4/m1014, Saiga-12/s12k, S686),
    sniper 4 (AWM, M200, Kar98k, M82) + DMR 2 (SVD, Mini-14), LMG 3 (M249, DP-28, RPK), pistol 5 (Desert Eagle, Glock 18C, USP-S, M1911, M9),
    AR 5 (FAMAS, AS VAL, Honey Badger/badger, FN FAL, Galil ACE) + jarak dekat 4 (pisau komando = pisau lama, karambit, kukri, tomahawk).
  - WeaponDef diperluas (field opsional, tanpa nilai = AR GDD): cls, pellets, headMult (shotgun 1.5), spreadHip/Ads, falloff [mulai, rentang,
    min], moveMult, equipTime (SMG 0.45, LMG 0.75, pistol 0.23–0.30), sprintToFire (SMG 0.08), adsTime (sniper), reload 'shell' + shellTime,
    action 'pump'|'bolt'|'slide', crouchRecoil (LMG 0.60), suppressed/hearRadius, sound (profil sintesis), scopes/defScope, role.
    Nilai efektif lewat `combat/weaponStats.ts`; `Damage.falloff(d, w)` / `damage()` (headMult), `Recoil.stanceMult(.., w)`.
  - Perbaikan atas dokumen (disetujui): (1) tombol 1 utama · 2 pistol · 3 pisau · 4 K-400 · 5 flashbang (Bindings v3 + migrasi
    v2 → v3: hanya tombol yang masih bawaan digeser); (2) pisau komando tetap angka lama XCFG.knife (dokumen 45/75, belakang 150 tidak
    dipakai); (3) pola pellet shotgun = angka dokumen × 3 (hip) / × 3.5 (ADS) — angka mentah terlalu sempit (Remington one-shot ±17 u,
    SPAS ±21 u, padahal maksud dokumen ±10 u / 13–14 u); simulasi (applySpread asli + siluet R6) dikunci di tests/weaponsX.test.ts;
    (4) angka teks dokumen yang meleset hanya deskripsi (DP-28 one-tap ±66 u, Mini-14 ±84 u; kecepatan dokumen memakai 8.5 u/s).
  - WeaponSystem: DUA senjata api (`Gun` primary/secondary: def, scope, mode, isi, cadangan, nextShot & lastShot per senjata → ganti ke pistol
    tidak mempercepat kokang bolt); getter def/ammo/reserve/modeIdx = senjata aktif (slot 'pistol' → secondary); `holdingGun`; reload
    selongsong (shellStart 0.35 s, tiap shellTime, menembak saat reload → berhenti, tembak setelah shellInterrupt 0.12 s; bus 'reload'
    stage 0/1 per selongsong/2); kokang pump/bolt (`Gun.cycleProgress`, bus 'cycle'); `adsP` progres optik → sniper/DMR spread
    hip→ADS smoothstep (quickscope butuh waktu buka scope); ADS di udara tidak pernah lebih rapat dari ADS diam (shotgun).
    `refill()` → kedua senjata penuh, prevSlot 'pistol' (Q = utama ↔ pistol). Slot 'pistol' (Slots.ts: SLOT_ORDER 5, isGunSlot,
    returnSlot → pistol bila utama dibuang; buang senjata → pegang pistol).
  - Shotgun (Ballistics.fireOne): pusat pola = crosshair, tiap pellet raycast sendiri (seed sama → prediksi klien = host), damage per korban
    dijumlah → SATU applyDamage/hitmarker (bagian = bagian dengan damage terbesar); tracer 1/3 pellet; ShotFx per pellet dengan bit
    `SHOT_PELLET` (klien: tanpa kilat/suara/selongsong untuk pellet 2+). XCFG.net.maxShotFx 24 → 48.
  - Loadout = {weapon, scope, pistol, pscope, melee} (`combat/Loadout.ts`: cleanLoadout memvalidasi kelas — pistol tidak bisa jadi senjata
    utama — optik (scopes/defScope), melee; loadoutOf, sameLoadout). Ikut di settings, room (LobbyPlayer), hello/act, 'start', 'spawn'
    (p/ps/m), cadangan pindah host (SaveEnt pistol/pscope/ammo2/reserve2/mode2/melee), Resume. Protokol: I.SLOT_PISTOL (bit terakhir
    u16), slot snapshot 3 bit (SLOTS ar/knife/grenade/flash/pistol — dulu 'flash' tidak tercatat → boneka tampak memegang senapan),
    OwnState ammo2/reserve2/mode2, MiscFx 8 = kokang.
  - Jarak dekat (`MELEES`): ringan = 'slash', berat = 'stab' (Melee.kindSpec per entitas; jangkauan, lari, angkat per senjata; backstab
    × dokumen); KillWeapon = id melee (killfeed nama, medali BLADE MASTER semua melee).
  - Tampilan: 30 model prosedural (`combat/weaponModelsX.ts`, perkakas `combat/modelKit.ts`: Builder, irons(), rail(), finish() →
    WeaponModel {geometry lengkap, vmGeometry tanpa bagian bergerak, part pump/bolt/slide + pivot, leftHand, pistol}); aturan sama
    dengan AR: sumbu laras y 0.28, garis bidik besi y IRON_Y, rel optik y 0.38 (sightline diuji untuk semua senjata × iron/red dot/holo);
    model jarak dekat diekstrusi (meleeModel, MELEE_SHAPE tip/mid/vmScale). Viewmodel: lengan kiri di titik model, pistol dua tangan
    (XCFG.viewmodel.pistolHip/pistolAdsZ/pistolArms), animasi pompa (tangan kiri ikut), bolt (angkat-tarik-dorong-kunci), slide menghentak,
    reload selongsong (miring + tangan kiri tiap selongsong). TPS: pistol dua tangan (XCFG.rig.pistolCrossDeg), Venny mode 'pistol'
    (IK dua tangan, PISTOL_REACH) + tangan kiri senjata panjang dari leftHand model (userData.custom). Killcam: ghost pistol + melee.
  - Suara: profil sintesis per kaliber (Recipes.gunshot: 556/762/9mm/45/57/12ga/magnum/sniper/heavy/suppressed), pumpAction, boltAction,
    shellInsert. Peredam: radius dengar bot 12/15/16 u, tidak tampil di radar (Minimap), kilat moncong kecil tanpa cahaya.
  - Loadout UI: tab kelas (AR/SMG/Shotgun/Sniper/DMR/LMG), kartu senjata (kaliber, mode, isi, peran, bar Damage/RPM/Kontrol/Gerak/Jarak),
    optik (fitScope), baris pistol + optik, baris jarak dekat; HUD bar slot 5 (nama pistol & melee), prompt "[2] pistol" saat amunisi habis.
  - Bot: XCFG.bots.weaponMix AR 0.6 / SMG 0.25 / LMG 0.15 (AR GDD + AR tambahan); shotgun & sniper/DMR tidak dipakai bot (butuh AI khusus).
    Pendengaran bot `weaponStats.hearRadiusOf` (5.56 35, 7.62/12ga/.50AE 50, sniper 60, peredam 12–16).
  - Terukur (browser, Latihan BH jembatan Barat): M416 41, MP5 34, Vector 26, P90 26, UMP45 37, MP7 29, UZI 25, FAMAS 35, AS VAL 42,
    Badger 40, Galil 45, USP-S 36, Glock 22, M1911 42, M9 30, Deagle 56 per peluru; shotgun ≤ 8 u one-shot, M870 di 20 u 31; AWM one-shot;
    reload selongsong & interupsi; pisau 70 / karambit 65 / kukri 90 / tomahawk mati (berat). Online 2 jendela: loadout (pistol, optik,
    melee) sampai host, tombol 2/3 tersinkron dua arah (boneka memegang pistol), shotgun teman & reload selongsong dihitung host, isi =
    host. TDM bot 45 s BH & SY (AR/SMG/LMG campur): 20–22 kill, 0 error konsol. Skrip lokal: scratchpad/pw/weap_*.js.

- Animasi reload realistis (permintaan pengguna 2026-12-02: "animasi reload semua senjata lebih realistis seperti game FPS lain, jangan
  hanya menundukkan senjata"; disetujui + "pilihan 1B" magazen jatuh = benda fisika terlihat pemain lain + "pilihan 2" variasi reload
  kosong). Durasi reload & titik komit 80% GDD TIDAK berubah; 100% prosedural.
  - Model murni `combat/reloadAnim.ts`: `RELOAD_OF` (40 senjata → gaya rifle / bullpup / grip (magazen di gagang SMG) / pistol / top
    (P90, DP-28) / belt (M249) / tube (shotgun pompa & semi, per selongsong) / break (S686) / clip (Kar98k) + tuas side / left / rear /
    top / bolt / slide / none); timeline keyframe {u, jangkar tangan `AN` (REST, MAG, VEST, CHARGE, COVER) + offset, keadaan benda `MS`
    (SEATED → GUIDE_OLD → HAND_OLD → GONE → HAND_NEW → GUIDE_NEW → SEATED), tarikan x, pose senjata g, bagian bergerak p}; cue `CUE` (u8,
    urutan = kode — jangan diubah: MAG_OUT, DROP, POUCH, MAG_IN, TAP, CHARGE, SLIDE, BOLT_OPEN/CLOSE, COVER_OPEN/CLOSE, BELT,
    BREAK_OPEN/CLOSE, EJECT, CLIP). Benda baru masuk TEPAT 0.80 (MAG_IN; sabuk: COVER_CLOSE). Reload KOSONG (amunisi 0 saat mulai,
    `WeaponSystem.reloadEmpty`) = magazen jatuh bebas lalu kokang tuas / bolt / lepas slide (slide pistol tertahan di belakang saat peluru
    habis: VmState.magEmpty); taktis = tarik, simpan, tepuk dasar. `sampleTimeline` tanpa alokasi, `timelineOf` cache indeks angka;
    `cuesBetween` = cue tepat sekali walau frame / snapshot melompat. Killcam FRELOAD = `encodeReload` (progres + 2 = kosong).
  - Model senjata (`modelKit.finish` + `ItemSpec`): benda reload di builder sendiri (magazen; magazen gagang `gripMag`; selongsong tabung
    `shellItem`; klip Kar98k (yang jatuh = klip kosong); 2 selongsong S686 di laras terbuka, jatuh 2 salinan) → `WeaponModel.item {geometry,
    pivot, axis, len, grip, inGun, dropGeometry, dropN, dropStep}` + `geometryNoMag` / `vmGeometryNoMag` (= lengkap − magazen); bagian
    bergerak baru 'cover' (tutup pengumpan M249, berengsel) & 'break' (laras S686). Keempat geometri berbagi SATU userData (`model`,
    leftHand, custom — IK Venny & rig TPS membaca geometri yang sedang terpasang). Geometri AR GDD sama (magazen hanya dipisah builder).
  - `entities/reloadPose.ts` = SATU sumber untuk FPS, TPS R6 & Venny: titik tangan & benda di ruang model (MAG = pivot + sumbu·x·len +
    grip; CHARGE per tuas, bolt = kenop bagian bergerak; COVER = tepi kiri tutup yang berputar; REST laras patah ikut berputar),
    `posePart` (slide terkunci, bolt angkat-tarik, tutup diangkat, laras dipatahkan), `dropPoint`.
  - Viewmodel — temuan uji visual (tangkapan layar u dibekukan): (1) pose senjata DIANGKAT ke tengah & dimiringkan (di tepi bawah layar
    magazen terpotong); (2) genggaman bawaan = telapak di BAWAH dasar magazen — kepalan balok 0.36 unit model > penampang magazen ±0.15,
    digenggam di tengah magazen tertutup tangan; (3) siku kiri & kanan TETAP di ruang kamera (lengan direntang ke sana) — lengan bawah
    kanan dulu ikut berputar bersama senjata dan menutupi magazen pistol; magazen di gagang (pistol, MP7/UZI): siku kanan +0.32 ke kanan;
    (4) bolt & klip Kar98k tanpa tangan kiri (kenop kanan = tangan kanan; kepalan di atas senjata menutupi layar); (5) benda isi-atas
    (P90, DP-28, klip, S686, M249) dimiringkan berlawanan (atas menghadap kiri, tangan datang dari kiri); (6) bullpup pose sendiri (lebih
    tinggi, moncong sedikit turun — lubang magazen di belakang gagang); (7) tabung: senjata naik & miring (XCFG.viewmodel.shellReload),
    tangan mengambil selongsong di bawah layar tiap siklus. Magazen lama = salinan jatuh keluar layar (ruang root, XCFG.reload.vmFall).
  - TPS: R6 = sudut bahu kiri per jangkar (`tpsArm`; rotasi Z = ayun ke dalam — Euler XYZ: rotasi Y hanya MEMUNTIR balok, jadi
    holdCrossDeg / pistolCrossDeg GDD efektif hanya puntiran, tidak diubah); benda reload & bagian bergerak = anak mesh senjata dunia
    (dibuat di setGun/setPistol → ikut setLayer pemain lokal; tersembunyi kecuali reload; geometri senjata tanpa magazen / tanpa bagian
    bergerak selama reload); Venny = IK tangan kiri ke titik ReloadPose (rompi = kantong di sabuk, lokal tulang dada).
  - Bunyi & benda jatuh dari ANIMASI rig (`BlockyCharacter`, entityId ≥ 0 — ghost killcam tidak): cue yang dilewati → bus 'reloadCue'
    (`Recipes.CUE_SOUND`: magazen keluar / masuk / kokang = resep GDD §10 tahap 25 / 60 / 85%, kini mengikuti gerakan; baru: kantong,
    tepuk, slide, bolt buka/tutup, tutup M249, sabuk, laras patah, selongsong terlempar, klip) & 'mag:drop' → `vfx/MagDrops.ts` (Rapier
    dinamis DEBRIS + CCD + BodyLerp, maks XCFG.reload.dropMax 12, hilang 10 s menyusut 0.6 s; tumbukan → 'mag:land' (bunyi, ≤ 2×);
    benda pemain lokal ikut layer badan 0.45 s (`ownHide`) → di FPS tidak ada gambar ganda dengan salinan viewmodel). WeaponSystem TIDAK
    lagi memancarkan 'reload' untuk magazen (shotgun tabung tetap per selongsong + MiscFx 5).
  - Online TANPA paket baru: `EF.RELOAD_EMPTY` (512) di snapshot; progres reload boneka diinterpolasi (`InterpBuffer.sample`, hanya
    maju dalam satu reload); boneka di tiap klien memancarkan cue & magazen dari animasinya sendiri → bunyi & magazen sinkron dengan
    tangan boneka (bukan dengan paket yang datang lebih dulu dari jeda interpolasi).
  - ATURAN: senjata baru WAJIB punya entri `RELOAD_OF` + `item` di model (test mewajibkan); geometri benda reload jangan digabung ke
    builder senjata; ubah urutan `CUE` = ubah kode jaringan/bunyi (jangan); pose senjata viewmodel baru diuji dengan pw/reload_look.js.
  - Terukur (2026-12-02, Iris Xe, MEDIUM): tangkapan layar FPS u dibekukan (0.1–0.95) 13 senjata × taktis/kosong (M416, AKM, AUG,
    P90, MP7, M870, S686, AWM, Kar98k, M249, DP-28, Glock 18C; magazen ditandai merah untuk cek terlihat/tertutup) + TPS dummy Latihan
    (R6 sisi kiri & kanan, Venny): magazen keluar, jatuh, magazen baru masuk, tutup M249 & laras S686 bergerak, 0 error. Bot MEDIUM 90 s ×
    3 (BH TDM, SY TDM, Lonceng Bomb): 0 anomali, frame p50 11.1 / p95 ≤ 11.4 / maks 22 ms, 0 frame > 50 ms, konsol hanya peringatan
    D3D X4122 lama. Online host + klien SY 9/9 (reload kosong host → boneka di klien: EF.RELOAD_EMPTY, urutan cue sama, magazen jatuh &
    menumbuk lantai di dunia klien; reload taktis klien lewat tombol R → amunisi = host, host melihat cue & magazen; 0 error).
  - Skrip lokal (scratchpad, bisa hilang): pw/reload_look.js [id,…] [u,…] [fps|tps] (env HILITE=1 magazen merah, YAW, PITCH; progres
    dibekukan lewat weapon.update = no-op), pw/reload_tune.js (mutasi pose langsung lewat import modul), pw/tps_look.js (dummy Latihan di
    arah paling lapang; arah pandang = `camRig.yaw`/`pitch`, BUKAN player.yaw), pw/montage.py (lembar kontak), pw/qa_online/reload.js.
    Dijaga tests/reloadAnim.test.ts (40 senjata × iron/optik: benda & geometri; timeline semua gaya × tuas × kosong; komit; DROP = GONE;
    cue sekali; benda tidak melompat; bagian bergerak; bunyi per cue; WeaponSystem; snapshot & interpolasi; killcam).
- Skin senjata (permintaan pengguna 2026-12-02; 10 desain pengguna "IDE SKIN SENJATA/*.png" — acuan saja, lokal, jangan di-commit —
  + 14 desain Claude; keputusan pengguna: skin MENEMPEL permanen di tiap senjata (sudah terpasang saat dipilih di Loadout, tidak bisa
  diganti), terlihat pemain lain, bot skin ACAK, SEMUA benda kebagian: 40 senjata api + 4 jarak dekat + K-400 + flashbang). Kosmetik
  murni (tanpa angka gameplay), 100% prosedural.
  - Data murni `combat/weaponSkins.ts`: `WSKIN_IDS` 24 (pengguna: Obsidian Gold, Titanium Prism, Venom Acid, Arctic Glacier, Crimson
    Ronin, Cyber Pulse, Desert Tiger, Hazard Industrial, Molten Forge, Neon Synthwave; Claude: Batik Parang, Mega Mendung, Digital Urban,
    Woodland, Carbon Strike, Damascus, Galaxy Nebula, Dragon Scale, Aurora Borealis, Royal Marble, Storm Surge, Sakura Bloom, Gold Rush,
    Wasteland Rust), `WSKIN_NAME`, `WSKIN_SWATCH`, `SKIN_ITEMS` (46), `FIXED_WSKIN` (desain pengguna di senjata yang digambar di
    acuannya: M416 obsidian, AUG prism, P90 venom, AWM arctic, AKM ronin, Vector cyber, SCAR-L tiger, SPAS-12 hazard, Beryl molten,
    Desert Eagle synthwave; sisanya ±2 benda per skin, satu kelas tanpa kembar; pisau ronin, K-400 venom, flashbang arctic),
    `botWeaponSkin(seed, id, item)` (hash seed match `ctx.net.seed` + id entitas + benda → host & klien sepakat TANPA paket baru),
    `skinsFor(loadout, bot, seed, id, pickup)`. `Entity.skinBot` (bot & dummy; slot pemain AFK/terputus yang dimainkan bot tetap skin
    manusianya) → `applyLoadout` menghitung `Entity.skins` → `BlockyCharacter.setWeaponSkins` (senjata dunia, pistol, benda reload,
    pisau, granat di tangan). Senjata dipungut (offline) membawa skin pemilik lamanya (`Entity.pickupSkin`, hanya untuk jenis itu;
    respawn ke loadout pilihan → dihapus); `WeaponDrops` menyimpan skin; magazen jatuh (`mag:drop` membawa material), granat dilempar
    (`GrenadeManager`: host & klien dari skin pelempar `ctx.byId`), ghost killcam & lengan FPS (`Viewmodel`, material VM terpisah)
    memakai skin yang sama.
  - Pola `combat/skinArt.ts`: 24 pelukis kanvas 256² (`SKIN_TEX`) → per skin 2 lapis: warna (A = topeng menyala) & bantu (R logam,
    G kilap, B derau aus bersama `noiseLayer`); `SKIN_LOOK` per skin (ubin, cat kedua + campuran, menyala, logam, garis tepi, aus,
    iridesen, denyut / kilat / kerlip, `lower` = batas dua warna). `vnoise` memakai kisi hash per (periode, benih) (`hashGrid`,
    identik byte per byte dengan hash langsung: 24/24 skin hash sama, lukis 308 → 246 ms).
  - Shader `combat/skinMaterial.ts`: SATU DataArrayTexture 48 lapis (24 × warna + bantu; data 12.6 MB, ±16.8 MB GPU dengan mipmap),
    diunggah sekali (data dipegang untuk konteks WebGL pulih) + suntikan onBeforeCompile ke MeshStandardMaterial senjata, kunci program
    'wskin1' → semua skin berbagi SATU program per scene (beda skin = uniform). Triplanar di ruang model (tanpa UV); kelas cat per
    verteks di atribut `skinC` (`modelKit.PAINT`: NONE optik / METAL laras, rel, detail kecil (`isMetalBox`) / MAIN / SEC = bagian jauh
    lebih gelap (`paintClassifier`)), koordinat muka balok `skinF` (garis tepi menyala / list emas, tepi aus); dua warna (`lower`: cat
    utama di bawah y model itu = cat kedua — Cyber Pulse, Neon Synthwave), motif menyala tetap utuh di cat kedua, aus dari derau
    bersama, iridesen fresnel, emissive (ikut bloom HIGH+) dengan denyut / kilat petir / kerlip bintang dari `skinClock`. `SkinMaterials`
    per material dasar: `WORLD_SKINS`, `VM_SKINS` (`skinMat(id, vm)`), pratinjau Loadout (CharPreview, pantulan studio sendiri).
    Pemanasan `skinWarmMaterials()` (Engine.warmup, dunia + viewmodel) → 0 program baru saat match mulai.
  - Pelukisan ±0.25 s total (Iris Xe; Aurora terberat 41 ms). Antrean menu idle `Game` diurutkan ulang: atlas karakter bot → karakter
    pilihan pemain (operator / Venny) → skin senjata (`paintNextSkin`, beberapa per tick sampai 12 ms, jeda 16 ms) → templat Venny
    sisanya (dulu 2 templat Venny ±350 ms lebih dulu → match yang dimulai ±2.5 s setelah menu membeku ±0.4 s saat klik Mulai); sisa yang
    belum dilukis = sinkron saat tekstur pertama dibutuhkan (`skinTexture()`: play() / pratinjau Loadout).
  - UI: kartu senjata & jarak dekat di Loadout menampilkan nama + titik warna skin tetapnya (`skinTag`), baris "Benda lempar — skin
    tetap" (K-400 & flashbang), pratinjau karakter memegang senjata berskin; tanpa pemilih skin (keputusan pengguna).
  - ATURAN: (1) benda baru WAJIB punya entri `FIXED_WSKIN` + model lewat `modelKit.Builder` (atribut skinC/skinF; geometri non-balok
    mis. ekstrusi pakai `NO_EDGE`) — test mewajibkan. (2) Mesh TERSEMBUNYI bermaterial senjata/skin jangan bergeometri kosong
    (`new BufferGeometry()`): `renderer.compile` (Engine.warmup) menelusuri objek tersembunyi juga, dan geometri tanpa posisi/normal =
    varian program terpisah (flatShading, tanpa vertexNormals) yang baru dikompilasi saat match → pakai `WeaponModels.PLACEHOLDER_GEO`
    (segitiga nol ber-normal). (3) Ubah pelukis → cek galeri (skrip lokal pw/skin_gallery.js); pola dilukis sekali, tanpa unggah
    sebagian.
  - Terukur (Iris Xe, MEDIUM): galeri studio 24 skin × M416 + 46 benda tetap (desain pengguna berdampingan dengan acuan); di game semua
    slot FPS/TPS, dummy bot acak, magazen jatuh, granat dilempar, senjata dibuang & dipungut (skin bot ikut), Loadout 1366/800 px tanpa
    luber, 0 error; match pertama halaman (A/B dengan HEAD a91a325 di port lain): antrean selesai ±1.2–1.8 s setelah menu tampil →
    play() 44–49 ms (HEAD 46–53), frame pertama ±145 ms = sama dengan HEAD (fenomena lama); 2.5 s setelah menu play() 72 ms (HEAD 222);
    program baru saat match mulai 0 (HEAD 1); online host + teman 10/10 (skin & material 10 entitas identik di kedua sisi, pistol &
    granat teman berskin di host & layar teman, respawn tetap, 0 error); QA bot BH TDM / Lonceng Bomb / SY Eliminasi 0 anomali, frame
    p50 11.1 / p95 ≤ 11.5 ms. Skrip lokal (scratchpad, bisa hilang): pw/skin_gallery.js [all|m416|fixed|user|items:id=skin,…],
    wskin_game.js, wskin_pick.js, wskin_menu.js, wskin_progs.js, wskin_playtime.js, first_match.js <port> <tunggu,…>, wskin_hash.js,
    wskin_online.js. Dijaga tests/weaponSkins.test.ts (+ skin di tests/weaponDrops.test.ts).
- Bot manusiawi (permintaan pengguna 2026-11-25: "bot kurang realistis", ide dari obrolan Google AI mode; disetujui "gas kerjakan semua"
  untuk 3 paket bidikan / tempur / patroli & tim). Tabel kesulitan GDD §11.5 TIDAK diubah; semua angka baru di `XCFG.bots.human`
  (+ `human.diff` per kesulitan). FSM GDD §11.2 tetap, ditambah state `EVADE`.
  - Bidik (`src/entities/botAim.ts`, murni): sentakan berprofil minimum-jerk dengan kecepatan PUNCAK = turn rate GDD (dulu putaran
    kecepatan konstan yang berhenti mendadak = turret), ujung kelewatan/kurang + meleset tegak lurus lalu dikoreksi pelacakan
    (feedforward kecepatan target); tujuan melompat (> ½ flickMin per langkah) → sentakan direncanakan ulang dari pose sekarang
    (terukur: kecepatan bidik maks 1775 → 519°/s, p99.9 416). Menoleh santai (patroli) = 45% turn rate.
  - Reaksi: rata-rata nilai GDD × jitter 0.8–1.2 × (1 + 0.35·(sudut/½FOV)²) × (1 + 0.25·jauh) × waspada 0.85 × sudah membidik ke
    sana (≤ 15°) 0.85, clamp 0.7–1.8.
  - Syarat tembak §11.4 (deviasi < 2.5° hip / 1.2° ADS) diukur terhadap titik bidik yang DIMAKSUD (target + error GDD + kaget;
    `gateIntent` 1). Dulu terhadap pusat target → error GDD hanya MENUNDA tembakan (di jarak ADS bot diam ±1.6 s menunggu error
    < 1.2°, lalu nyaris selalu kena: akurasi 64–71%); kini tembakan awal meleset lalu membaik (maksud §11.4). `aimLag` (Mudah 0.14 /
    Normal 0.10 / Sulit 0.07 s): bidikan tertinggal di belakang target yang bergerak (strafe/lompat pemain berguna). Kaget (startle,
    meluruh 0.45 s): kena tembak 3.0/2.0/1.2°, peluru lewat ≤ 1.6 u dari kepala 1.6/1.1/0.7°. Target tak terlihat → bidik posisi
    terakhir (dulu bagian tubuh target, menembus dinding).
  - Tempur (`src/entities/botTactics.ts`, diuji dengan collider Rapier map asli): geser–berhenti–tembak diputuskan per burst
    (counterStrafe 0/0.6/0.9; tunggu ≤ 0.15 s sampai < movingSpeed); posisi tempur dari balik cover (`fightSpot`: node cover ≤ 9 u,
    biaya jalur ≤ 1.6× + 2, mata jongkok tersembunyi dari mata ancaman, titik intip = berdiri di balik cover rendah atau geser ±1.6/2.6 u
    yang punya LOS mata berdiri → dada ancaman; siklus sembunyi 0.45–1.1 s ↔ intip 1.2–2.4 s, reload saat sembunyi; peluang pakai
    0.5/0.8/0.95); RELOAD saat terlihat → menuju cover ≤ 10 u (GDD "strafe menuju cover"; dulu strafe acak); EVADE: granat musuh ≤ 10 u
    yang terlihat / terdengar memantul → sadar 50/80/95% → jeda 0.6/0.4/0.25 s → lari ke node yang terhalang dari titik ledak atau
    ≥ 11 u (`fleeNode`; terpojok: minimal menjauh 2 u); kena tembak penyerang tak terlihat → hanya ARAH ±20° & jarak ×0.7–1.3 (dulu
    posisi PERSIS = satu-satunya "cheat" bot) → 70% cari cover ≤ 12 u (sisanya menoleh & investigasi); tertekan (≥ 2 peluru lewat,
    penembak tak terlihat) → cover. TAKE_COVER: biaya JALUR ≤ 25 u (GDD §11.9; dulu jarak lurus) + pengaman keluar 6 s.
    Granat §11.8 hanya ke posisi yang DILIHAT sendiri (`seenAt`), bukan perkiraan/callout (dulu laju lempar sempat 2× lipat).
  - Patroli & tim: titik pandang = ±10 u ke depan sepanjang jalur (mengantisipasi belokan), lirik node yang BARU terlihat 6–40 u di
    depan/samping (4 raycast per think, cooldown 4 s per node, sisi lawan diutamakan), arah waspada (kena tembak / peluru lewat /
    callout) 2.5 s, arah investigasi; sprint hanya di luar zona kontak (node sisi lawan / waspada ≤ 8 s / laporan musuh ≤ 35 u);
    jeda 0.35–0.9 s (30%) di persimpangan ≥ 3 cabang sambil melirik cabang lain; callout `BotDirector` (jeda 0.9–1.8 / 0.6–1.4 /
    0.5–1.0 s, posisi ±2 u, 1 laporan per musuh tiap 2 s, ≤ 45 u; responden ≤ 1/2/2 rekan bebas terdekat → INVESTIGATE, responden
    ke-2 ke node lain ≥ 6 u dari yang pertama; rekan lain hanya menoleh & waspada). `BotDirector.reset()` tiap match / ganti map.
  - Navigasi: node awal jalur = node terdekat yang bisa didatangi LURUS selebar badan (2 sinar lutut ±0.8 + dada; beda tinggi ≤ 6 u,
    juga saat di tangga). Dulu node terdekat saja → bisa di balik dinding (terukur: bot di tangga BH macet ke node arsip; cover di balik
    dinding 50 s). Node awal dilewati hanya bila node kedua juga lurus; macet 3 s → jalur ulang dengan node awal LAIN.
    `GrenadeManager.forEachLive` kini memberi id granat (bot mencatat granat yang sudah disadari).
  - Terukur (bot vs bot 90 s, Normal, pemain dikeluarkan; skrip lokal `.playwright-mcp/bot_measure.js`; lama → baru): akurasi 64–71% →
    29–42%; sprint di setengah map lawan 33–46% → 0%; bot diam sungguhan ≥ 5 s: 0; median tembakan pertama kena setelah melihat
    0.56 → 0.58 s; kena ≤ 1 s setelah melihat 19 → 25%; damage/s saat musuh terlihat 48 → 64; kill/menit BH ±24 → ±29, SY 26 → 29
    (bot menembak di jendela yang dulu dipakai menunggu; dengan gateIntent 0 kembali ±21). Mudah (baru): 36 dmg/s, kena ≤ 1 s 12%,
    median kena 0.99 s. Sulit SY: 36 kill/menit, akurasi 43%. Frame tetap 11.1 ms (MEDIUM, Iris Xe), 0 error konsol.
  - Bila pengguna merasa bot terlalu tajam: turunkan `gateIntent` (≤ 0.4 = mendekati perilaku lama, akurasi naik lagi ±60%) atau
    naikkan `aimLag`; nilai GDD §11.5 tetap perlu persetujuan.

- Akun & leaderboard (permintaan pengguna 2026-11-26: "leaderboard di halaman utama" + "akun ter-register agar nama tidak berubah-ubah",
  syarat "security harus aman — menyimpan data orang lain"). Angka/aturan di `src/game/Leaderboard.ts` (murni) + `supabase/accounts.sql`.
  - MODEL KEAMANAN: kunci publik (anon/publishable) ada di bundle → SEMUA aturan ditegakkan DATABASE. `supabase/accounts.sql` (dijalankan
    pemilik di SQL Editor, aman diulang): tabel `profiles` (id = auth.users, username unik tanpa beda kapital, banned) & `match_results`
    (satu baris per (user, match_key), constraint rentang & konsistensi: hs ≤ kill, pisau + granat ≤ kill, streak ≤ kill, assist flash ≤
    assist, skor ≤ 125·kill + 50·assist, kill·2 ≤ durasi, durasi 30–7200, humans 2–10) — hak tabel DICABUT dari public/anon/authenticated
    (Supabase memberi ALL secara bawaan) + RLS aktif TANPA policy (dua kunci; JANGAN pakai FORCE RLS — fungsi milik pemilik tabel harus
    tetap bisa). Pintu satu-satunya = fungsi SECURITY DEFINER `set search_path = ''` (nama lengkap): `get_my_profile`, `set_username`
    (regex ^[A-Za-z0-9_]{3,16}$ + wajib huruf, nama terlarang `sw_reserved`, ganti nama 30 hari kecuali beda kapital), `delete_my_account`
    (hapus auth.users → cascade), `submit_match` (hanya untuk auth.uid(); batas laju ≥ 30 s, ≤ 60/24 jam, durasi ≤ jeda sejak kiriman
    terakhir + 60 s; duplikat diabaikan) — EXECUTE hanya authenticated; `get_leaderboard(board, period, limit ≤ 50)` — anon & authenticated,
    hanya username + angka, HANYA match TERKONFIRMASI (≥ 1 akun lain yang tidak diblokir mengirim match_key sama ±3 jam), akun diblokir
    disembunyikan, mingguan sejak Senin 00:00 WIB, K/D min. 5/10 match, nilai 0 tidak tampil, peringkat sendiri ikut walau di luar batas.
    Email/password TIDAK pernah ada di tabel kita (Supabase Auth; password di-hash). Moderasi: `update public.profiles set banned = true …`.
  - Klien: `net/supabase.ts` (SATU klien Supabase lazy untuk signaling + akun; PKCE, persistSession, storageKey `studwarfare.auth.v1`) —
    `SupabaseSignaling` kini memakai klien bersama (terukur Supabase Realtime asli: gabung 1.5 s, match jalan). `net/Account.ts`
    (`account`: init (initialize → tukar ?code=, lalu bersihkan code/sb_flow_id/error dari URL), Google OAuth (redirect = origin + path;
    Redirect URLs Supabase harus pola `…/**`), daftar/masuk email, lupa password (PKCE: link harus dibuka di browser yang sama →
    PASSWORD_RECOVERY → layar password baru), username, keluar, hapus akun (konfirmasi ketik username), `submit`, `leaderboard` (cache 60 s);
    callback onAuthStateChange TIDAK menunggu panggilan Supabase lain (deadlock pustaka) → profil lewat setTimeout; pesan error dari kode
    (auth `error.code` / token SQL / PGRST202 = "server peringkat belum dipasang"), teks mentah server tidak ditampilkan; daftar & lupa
    password menjawab generik (tidak membocorkan email terdaftar); email sendiri disamarkan (`maskEmail`); kotak hitam tanpa email/token
    (log boot membuang parameter login).
  - Game: `Game.trackKill` / assist flash → `mlog` (kill jarak dekat termasuk popor, kill K-400, assist flash, kill senjata api terjauh);
    `MatchManager.playedT` (detik PLAYING semua ronde, ikut `MatchSave.played` saat pindah host); layar hasil match ONLINE (TDM/Eliminasi)
    → `submitLeaderboard` (sekali per seed host = match_key; humans = entitas non-bot di NetStart; `buildReport` menjepit ke constraint
    database dan menolak match tak memenuhi syarat; gangguan jaringan → coba ulang sekali) + status di layar hasil (`Menus.setResultNote`).
    Username akun = nama pemain room (kolom nama Main Bareng terkunci).
  - UI (`Menus`): menu utama 2 kartu (`.main-wrap`; kartu utama 470 px) — panel Peringkat (Minggu ini / Sepanjang masa, 13 papan,
    baris dibangun dengan textContent), tombol akun; layar Akun (`showAccount`; digambar ulang hanya bila ringkasan keadaan berubah
    (`accountSig`) agar ketikan tidak hilang saat token diperbarui); datang dari link reset / baru masuk tanpa username → layar Akun otomatis.
  - Header situs `vercel.json`: CSP (`script-src 'self' 'wasm-unsafe-eval'` untuk Rapier, `worker-src blob:` untuk keep-alive & realtime,
    `connect-src` Supabase https/wss, `style-src 'unsafe-inline'` untuk atribut style menu), X-Frame-Options DENY + frame-ancestors,
    nosniff, Referrer-Policy, Permissions-Policy (mikrofon self untuk voice), COOP same-origin, HSTS. Terukur: build produksi + CSP →
    0 pelanggaran, Latihan Boston jalan.
  - Tests: `tests/accounts.test.ts` (aturan murni + cermin SQL: nama terlarang, papan, map, parameter submit, hak & search_path, fuzz
    2000 laporan), `tests/accountsSql.test.ts` (Postgres ASLI lewat devDependency `@electric-sql/pglite`, tiruan role & hak bawaan
    Supabase: anon/authenticated tidak bisa menyentuh tabel, validasi, batas laju, konfirmasi, blokir, hapus akun, 300 laporan
    `buildReport` diterima). Browser (skrip lokal scratchpad/pw: acct_ui.js — build produksi + CSP + Supabase TIRUAN lewat route:
    XSS username tampil sebagai teks, masuk/daftar/lupa/reset password PKCE, Google authorize PKCE, hapus akun wajib konfirmasi;
    acct_online.js — 2 jendela, kiriman hasil per pemain dengan match_key/humans/durasi/statistik benar, tidak dobel; real_signal.js).
  - Cache papan peringkat (QA #2 SEC-12, 2026-12-02): `get_leaderboard` (kini VOLATILE — panggil lewat `rpc()` POST, bukan GET) menyimpan
    hasil LENGKAP per (papan, periode) di `lb_cache_rows` + `lb_cache_meta` (awal periode); trigger `lb_cache_clear` (statement-level
    pada match_results & profiles) mengosongkan meta setiap data berubah → hasil selalu sama persis dengan menghitung langsung;
    panggilan berulang anon tanpa perubahan data cukup membaca cache; hitung ulang bersamaan dicegah `pg_try_advisory_xact_lock` per
    papan. Tabel cache: hak dicabut + RLS (dua kunci). PENGGUNA perlu menjalankan ulang supabase/accounts.sql. tests/accountsSql.test.ts.
  - Belum / batas: statistik dihitung browser pemain (P2P) → 2 akun yang berkomplot tetap bisa memalsukan (diperlambat batas + blokir);
    nama tamu di room tidak diverifikasi (papan memakai username akun); Tantangan Latihan (time trial) tidak dibuat (hasil solo tidak
    bisa dicek silang). Pengaturan Supabase (Redirect URLs, Confirm email, password 8 + huruf/angka, Google OAuth, SMTP) dilakukan
    pemilik — lihat README "Pasang online" langkah 6. Email bawaan Supabase HANYA terkirim ke anggota tim organisasi (alamat lain →
    `email_address_not_authorized`, game menyarankan Masuk dengan Google; lupa password tetap generik) → SMTP sendiri WAJIB agar
    pemain lain bisa daftar pakai email. CAPTCHA Supabase jangan dinyalakan (klien belum mengirim captchaToken).

- Audit menyeluruh + tipografi FPS (permintaan pengguna 2026-11-27: "cek seluruh game — UI, engine, fisika — bug/error/hardcode yang
  tidak kelihatan, perbaiki tanpa mengubah struktur gameplay; ganti semua font UI agar gaming banget"):
  - Cara audit: penjelajahan runtime (skrip lokal pw/audit_sweep.js: semua layar menu + semua tab, 3 ukuran jendela, TDM 3 map,
    Eliminasi, Latihan, pause, layar hasil; catat console error/warning, pageerror, promise gagal, elemen meluber), kebocoran
    (pw/prog_leak.js: program shader 50 / heap ±73 MB / listener EventBus 34 stabil antar match; geometri naik lalu datar = cache model
    senjata per id), pindaian pola (catch kosong, innerHTML + nama (semua pintu masuk lewat cleanName), storage, JSON.parse, listener
    global, angka gameplay di luar config), tsc lebih ketat, fisika (jalan 8.10 / jongkok 4.32 / sprint 11.48 konstan, meluncur di
    dinding, undakan 0.4, puncak lompat 1.382), online 2 jendela.
  - Diperbaiki: (1) `Peer` kanal reliable: JSON.parse DAN penanganan pesan dulu satu try/catch "pesan rusak" → bug di logika room/match
    ditelan diam-diam; kini hanya parse yang dibungkus, error penanganan terlihat (konsol + kotak hitam). (2) `protocol.decodeCommands`
    (data teman, tidak dipercaya): jumlah perintah dibatasi isi paket (17 B/perintah; paket terpotong tidak melempar RangeError), sumbu
    gerak dijepit [−1, 1]; `decodeSnapshot` paket rusak → null. (3) Atlas Venny dibaca balik getImageData 3× → kanvas
    `willReadFrequently` (`Atlas(rng, readback)`; peringatan konsol hilang). (4) tsconfig `noUnusedLocals` / `noUnusedParameters` /
    `noImplicitReturns` aktif (kode mati dibuang: properti `scene` tak terpakai di GrenadeManager & Vfx, `SnapStats.now`, impor).
  - Keputusan pengguna (opsi A): koreksi prediksi klien saat sprint berdesakan dengan rekan di awal ronde (online 5v5: 16 koreksi
    0.07–0.44 u dalam ±4 s, 0 saat lapang; sebab: kapsul karakter saling menahan, klien melihat rekan ±0.1 s di masa lalu) → tabrakan
    antar rekan setim dimatikan — lihat "Tabrakan karakter per tim" di Keputusan implementasi.
  - Tidak diubah (dilaporkan): peringatan presisi compiler shader D3D dari dalam three.js (bukan kode kita); Eliminasi: ronde seri
    persis (jumlah hidup & total HP sama saat waktu habis) tidak menambah skor → secara teori ronde berulang (aturan gameplay, sangat
    jarang).
  - Tipografi (`src/ui/fonts.ts` + `hud.css`): FONT SISTEM saja (tanpa file aset, lolos CSP) — `--font-ui` (teks umum, font-stretch
    semi-condensed) & `--font-display` (judul, angka HUD, tombol, label, killfeed, radar, papan nama: condensed tebal, kapital untuk
    judul/tombol/label; angka tabular). Bahnschrift (DIN bawaan Windows 10/11, lebar variabel) → DIN / Avenir Next Condensed (macOS) →
    Roboto Condensed ('sans-serif-condensed', Android/ChromeOS) → Arial Narrow / Impact. Teks penjelas di dalam tombol (kartu map,
    sub-label) & tombol Google tetap huruf biasa. Kanvas: `canvasFont(px, weight)` (radar "U", kartu map Acak, angka damage melayang).
    Papan nama "VENNY" di rompi (tekstur karakter) tidak diubah. tests/fonts.test.ts menjaga CSS = TS & tanpa @font-face/URL font
    (vitest `css.include: /hud\.css/` agar `?raw` berisi). Terukur: semua layar tanpa elemen meluber di 800×500 / 1280×720 /
    1366×768 / 1920×1080.

- Karakter operator (permintaan pengguna 2026-11-27: 10 desain baru Karakter/PHARAOH, FROST, IGNIS, GHOST-09, NOVA, SPECTRE, TITAN,
  VALKYRIE, VALIANT, REAPER .png — hanya acuan, folder Karakter/ di-.gitignore; usulan Claude disetujui "setuju bro, gas semua"):
  - Varian (`entities/variants.ts`): `SKIN_IDS` (pharaoh, frost, ignis, ghost09, nova, spectre, titan, valkyrie, valiant, reaper), `SkinId`,
    `SKIN_NAME`, `isSkin`; `Variant` = 'm' | 'f' | 'v' | SkinId → semua jalur data (settings, room, hello, 'start', 'spawn', cadangan
    pindah host) memakai cleanVariant/isVariant yang sama (versi lama/nilai asing → pria). Pilih di Loadout (grid 13 tombol: Pria · Wanita
    · Venny ★ · 10 operator bertitik warna). Bot tetap `botVariant` pria/wanita berpakaian tim (keputusan pengguna).
  - Tampilan `src/entities/skins/` (100% prosedural, gaya balok R6 seperti CharacterArt): `kit.ts` (pelukis bersama: kain, pelat zirah
    berpaku/bergores, MOLLE, kantong, gesper, lutut segi delapan ber-potongan alpha, sepatu bot, loreng poligon, serat karbon, kain robek,
    jaring ghillie, peluru, kisi, chevron hazard, lensa MENYALA, tangan blocky), satu file per karakter (head/upper/lower/legR/legL + `arm(o,
    band)` + warna serpihan + warna lengan FPS), `index.ts` (registri `skinArt(id, team)`: 1 atlas 1024² + topeng menyala 512² per
    karakter, dibuat saat pertama dipakai 12–31 ms, dipakai kedua tim; per tim hanya geometri lengan yang beda). 7 draw call per karakter.
  - BAGIAN MENYALA (visor, mata, NVG, reaktor, tabung, garis gauntlet, layar holo): `Atlas.pxGlow/regionGlow` melukis topeng di kanvas
    setengah resolusi; shader karakter (BlockyCharacter, onBeforeCompile yang sama dengan probe) menambah
    `totalEmissiveRadiance += warna atlas × topeng × XCFG.skins.glow` — tidak terpengaruh cahaya/bayangan/probe, ikut bloom HIGH+, kilat
    kena tembak & denyut perlindungan (emissive) tetap jalan; pakaian klasik/Venny memakai topeng hitam 1×1 → SATU program shader.
  - BAN LENGAN TIM (`XCFG.skins.band` biru 0x2f7dff / merah 0xf23a2e, sedikit menyala bandGlow/bandStripeGlow): region dilukis 2× per
    atlas, dipasang di lengan atas tiap karakter (tinggi menyesuaikan bahu/pauldron).
  - Detail per karakter: Pharaoh (topeng serigala hitam-emas bersegi, telinga runcing miring, moncong, mata emas menyala, mantel panjang
    berlapis merah, bahu emas 2 tingkat, sarung tangan berbuku emas), Frost (helm FAST putih, goggles biru menyala, kerah bulu, jaket salju
    loreng poligon menggembung, rompi abu + radio, bot salju), Ignis (helm gunmetal, goggles oranye, masker gas + filter berlingkar
    menyala, jaket oranye bergaris, rompi olive + 2 tabung menyala, alat ukur, granat bergaris menyala, ransel tangki + 2 pipa knalpot),
    Ghost-09 (tudung karbon, visor cyan, respirator, zirah dada bergaris cyan, jubah bahu kiri, layar holo lengan kiri), Nova (helm hitam-
    ungu, visor detak jantung ungu, headphone kuning, hoodie, rompi kuning, granat ungu, sneakers), Spectre (tudung loreng, NVG 3 lensa
    hijau, selendang & jubah ghillie berlubang robek, sabuk peluru, lengan berbalut perban), Titan (helm berat bercelah visor amber,
    bahu raksasa chevron hazard, zirah olive berpaku, sabuk peluru, ransel, gauntlet & bot zirah), Valkyrie (wajah perempuan bermata,
    topeng oni merah bertaring emas, rambut berponi + kuncir tinggi, jaket kulit merah-hitam, bahu emas, perut terbuka, harness paha
    merah, KATANA bersarung di punggung — hiasan, senjata tetap Loadout), Valiant (zirah putih-biru, visor V oranye, reaktor dada
    menyala, unit pendorong bercincin menyala, piston lengan & kaki), Reaper (tudung robek, topeng paruh batu retak, goggles hijau,
    respirator, 3 botol hijau di selempang, gauntlet bergaris hijau, mantel compang-camping).
  - Lengan FPS (`Viewmodel.setOutfit`): warna lengan/manset/sarung tangan/jari per karakter (`skinFps`). Pratinjau Loadout, killcam
    (ghost), serpihan mati (`debrisMaterial`) memakai atlas yang sama. Hitbox tetap balok GDD (telinga, bahu besar, jubah, mantel = tampilan).
    Mantel/jubah menempel badan bawah/atas → kaki bisa menembus saat langkah lebar (gaya Roblox, diterima).
  - Pemanasan: atlas karakter pilihan pemain disiapkan saat menu idle (Game warm list); karakter lain dibangun saat entitasnya dibuat.
  - Terukur (browser): 10 karakter di pratinjau (depan/samping/belakang/tim Merah + wajah dekat) 0 error; Latihan: 10 dummy berkostum operator
    + lengan FPS Valkyrie, TPS, mati/serpihan; online 2 jendela: host Nova (Biru) & teman Titan (Merah) tampil sama di kedua sisi, bot tetap
    klasik, respawn tetap Titan; draw call 54 pada pandangan 10 operator. Skrip lokal: pw/skin_look.js, skin_face.js, skin_game.js,
    skin_online.js (+ mv2/montage.py lembar foto). Dijaga tests/variants.test.ts.

- Bintang kill (permintaan pengguna 2026-11-27; desain usulan Claude disetujui "setuju semua saran"): di kanan bar HP (`.hp` →
  `.kstars`, `src/ui/KillStars.ts`) satu bintang emas per kill dalam NYAWA INI; kill headshot = bintang BOLONG di tengah (lubang peluru:
  mask radial + cincin gelap). Jumlah = `Entity.streak` (hitungan medali streak & papan "Streak Terpanjang", host & klien) → mati,
  respawn, ronde Eliminasi baru = kosong (bintang memudar berurutan); match baru = kosong seketika (`Game.startMatch`; lanjut match
  setelah pindah host TIDAK direset → pola headshot tetap, streak dari cadangan → bintang biasa). Pola headshot dari event 'kill'
  (`killEarnsStar`: kill sendiri atas musuh selagi hidup — kill yang dikreditkan setelah mati tidak memunculkan bintang).
  Maks `XCFG.hud.killStars.max` 10 bintang, sisanya "+N"; jarak tiap `group` 5 (selaras KILLING SPREE 5 / RAMPAGE 10). Bentuk =
  clip-path dari `starGeometry` (prosedural), sisi timbul conic-gradient, animasi muncul/pudar (ms di XCFG; `prefers-reduced-motion`).
  Layar ≤ 1100 px bintang 20 px; ≤ 860 px naik ke atas bar HP (16 px) agar tidak menabrak panel amunisi. Setelan `killStars`
  (Pengaturan → HUD, bawaan ON). Terukur (browser): Latihan/TDM/Eliminasi + online 2 jendela (kill teman dihitung host → bintang &
  bolong di layar teman, kill host hanya di layar host), 1920…800 px tanpa tabrakan amunisi/bar/chat, 0 error konsol. Skrip lokal
  (scratchpad, bisa hilang): pw/kstars.js, kstars_online.js, kstars_menu.js. Dijaga tests/killStars.test.ts.

- Menonton rekan tanpa "kamera di dalam kepala" (laporan pengguna 2026-11-27 + 2 tangkapan layar: setelah mati, layar MENONTON hanya
  menampilkan pilar/pojok tanpa badan rekan; disetujui "gas kerjakan semua"): sebabnya rekan membelakangi pilar/dinding/peti → spring
  arm §9.2 memendek ke 0.6 u = di dalam kapsul 0.8 (terukur: rekan menempel pilar Atrium B / dinding Barat / pilar West Long → kamera
  0.6 u dari leher, normal 4.77). Kini `src/entities/specCam.ts` (murni, tanpa alokasi): tiap frame `CameraRig.armFree` (sphere cast
  spring arm yang sama, tanpa mengubah kamera) mengukur lengan; sudut sekarang dipertahankan selama ≥ keep 1.9 u; terhalang → sudut
  pertama 0/±35/±70/±110/±150/180° dengan lengan ≥ want 2.6 u (sudut sekarang dapat bonus 0.25 agar tidak berkedip); semua < eye
  1.2 u → tampilan dari mata rekan (rig 'fps', badannya disembunyikan) sampai ada arah ≥ want; kembali ke belakang rekan setelah arah 0
  bebas 0.6 s; sudut diperhalus 6/s (angka `XCFG.camera.spectate`). `Game.spectate / specHide / stopSpectate` memulihkan visibilitas.
  Terukur (browser): 3 pose menempel → sudut 70°, lengan 4.77 u, badan rekan terlihat; menonton bot alami 150 s (123 sampel): lengan
  median 4.77 / p10 3.68, sudut ≠ 0 12×, mata 0×, < 1.4 u hanya 2 sampel singkat saat lewat celah spawn Biru (badan disembunyikan);
  TPS sendiri menempel pilar → lengan 0.6 → badan disembunyikan, menjauh → tampil lagi; 0 error konsol. Skrip lokal (scratchpad):
  pw/spec_wall3.js, spec_nat.js, tps_wall.js. Dijaga tests/specCam.test.ts.

- Map Meridian Vault + mode Bomb Mission (permintaan pengguna 2026-11-27; dokumen pengguna "IDE MAP BARU (BOMB MISSION)/Stud Warfare —
  Blueprint Map Meridian Vault & Mode Bomb Mission.pdf" + 4 gambar Gemini, lokal saja, jangan di-commit; layout orisinal bank sentral,
  nama mode generik; review dilaporkan dulu → pengguna "gas", setuju semua saran):
  - Map `src/world/maps/meridian/` (layout, nav, colliders, visual (tekstur + material), emit, build, index); MapId 'meridian' (map ke-4,
    menu & papan "Raja Meridian Vault"). Koordinat dokumen × 2 di XZ = game (lihat "Denah x2"; Merah/penyerang babak 1 Barat Laut Z+,
    Biru Tenggara Z−). Bangunan 152 × 136 × 16.8 (area main 144 × 128 u ≈ 52 × 46 m — map terbesar): West Long marmer (jendela
    melengkung, skylight, pilar), Mid 3 elevasi (lantai 0 → platform 3 → dek 6.5), Site A ruang brankas (pintu bundar terbuka, kotak
    deposit, plafon kaset emas Y 10, strip merah), South Connector, Site B atrium (panggung bom 1.5, tangga kembar karpet → balkon U 6.5,
    6 skylight, papan "MERIDIAN VAULT"), terowongan B & Tangga Biru. 10 ramp convexHull (10.6°–18°; dokumen 20.6°–33° sebelum x2).
  - Perbaikan atas dokumen (dilaporkan & disetujui): manifest ±40 dari "74" balok → ruang tak terdefinisi diisi massa padat, dinding
    zona setinggi plafon 16 (dokumen 9–12: granat/peluru lewat di atas dinding), plafon rendah zona = massa; lubang ditutup (ambang pintu
    Mid → Balkon B 6.5, bordes puncak Tangga Biru, ambang Mid-West Y 3 (dulu parit 1 u × 3 u), celah 0.5 u samping pintu brankas);
    dinding dobel Site A/Mid dihapus; ruang tertutup di bawah dek Mid diisi; 4 node bot dokumen DI DALAM peti/meja + 4 menempel → graf
    dibangun ulang (91 node); garis pandang ke slot spawn ditutup: barikade papan di dalam pintu Selatan & Timur Spawn Merah (Timur
    setinggi ambang 7: garis pandang menurun dari dek), Spawn Biru = ruang slot dipisah dinding monitor CCTV dari lobi keluar (celah
    Timur + kantong Barat di balik barikade baja), sekat kotak deposit di Site A (dulu garis lurus West Long → Site A → South Connector →
    Spawn Biru ±52 u); konter Site A digeser 1.5 u; peti Mid Barat digeser 1 u; panggung B diperpanjang di bawah/antara tangga kembar;
    etalase Timur ke dinding. 5 slot per kelompok (dokumen 5v5), arah hadap per kelompok slot (`MapDef.spawnYaw`), `MapDef.floors` 2.
  - Denah x2 (laporan pengguna 2026-11-27 setelah mencoba: "map terlalu kecil — cepat ketemu musuh, C4 malah tidak terpakai, jadi
    seperti deathmatch; jalannya terlalu sempit", minta ±2× map lain): arsitektur dikali 2 di XZ, tinggi TETAP (pita cover §4.4, lompat,
    plafon, ambang, balkon sama) → pintu/koridor/ruang 2× lebih lebar, tangga 2× lebih panjang; prop (peti, meja, etalase, kios) tetap
    ukuran asli di posisi × 2 (yang menempel dinding tetap menempel), barikade spawn tetap setebal 1–1.2. +34 benda: pilar marmer
    `m_col` (West Long 2 setinggi plafon, penyangga balkon Atrium 2), peti/kios/etalase berselang di West Long, Mid-West, Mid (lantai,
    platform, dek), South Connector, terowongan B, Atrium (lantai, panggung, 3 balkon), pulau lemari deposit 6.2 di Site A. Zona bom
    16 × 16, `HOLD_RADIUS` bot 20. Visual: 14 skylight 8 × 8, 10 jendela, 51 lampu, kaset Site A tiap 4 u, papan nama 16 × 4, decal r 4.
    Nav 95 node (node × 2 + RS_MID, WL_NE, WL_W, A_S2; sisi asimetris x − z > 30 / < −30). Garis pandang spawn tetap 0 (skala XZ
    seragam menjaga garis pandang; benda baru hanya menambah penghalang). Terukur (Playwright, Iris Xe): muat bake 523 ms (medan 245),
    ±90k segitiga statis, 40 draw call; TDM bot 240 s 67 kill, 0 macet; Bomb Mission bot 2 match × 9 ronde: C4 ditanam di 5 & 6
    ronde (median ±32 s setelah ronde mulai), kontak pertama median 10.8 / 9.5 s, ronde median 46.8 / 35 s (denah lama, skrip & bot
    sama: 0 tanam dari 9 ronde, semua ronde habis saling bunuh, kontak pertama median 4.8 s, ronde median 13.3 s); pemain 13/13,
    online 8/8 (0 koreksi), menu 4/4 (kartu "52 × 46 m"), 0 error konsol. Skrip lokal: pw/mv_map.js (denah + nav tampak atas → PNG),
    mv2_look.js, mv2_stuck.js, bomb2_bots.js (waktu kontak & tanam per ronde), bomb2_player.js, bomb2_online.js.
  - Engine umum: `NavTemplate.levelTol` (opt-in; `NavGraph.nearest` memilih node selantai ±toleransi — map lama tetap aturan 0/10),
    `SpawnSystem.groupOf` (kelompok slot per tim; Bomb Mission menukar setelah tukar sisi), `MapDef.bombSites`, `XCFG.bots.lanesMeridian`.
  - Mode 'bomb' (angka `src/config/bombConfig.ts` = dokumen §8.1; aturan murni `game/BombRules.ts`; C4 `combat/C4Bomb.ts`): hanya di map
    berzona bom (play/room memaksa Meridian). COUNTDOWN = freeze 5 s, ronde 120 s, C4 tertanam → timeLeft = sumbu 40 s, ROUND_END 5 s,
    first to 5 (maks 9 ronde), skor tim = ronde (`isRoundMode`: tanpa respawn, menonton rekan, pip hidup). Penyerang = MERAH SETIAP ronde
    (`BOMB_CFG.attackers`, `attackersOf`; keputusan pengguna 2026-12-01: tanpa tukar sisi — dokumen menukar sisi setelah ronde 4, dihapus
    bersama jeda/banner "TUKAR SISI"). Pembawa bergilir adil (`pickCarrier`). Tahan E (atau tombol 6 =
    C4 di tangan + klik; aksi `bomb` Digit6, setelan lama diisi otomatis) di zona = tanam 4 s; bertahan ≤ 3 u & menghadap ≤ 60° = jinak
    5 s (satu orang); gerak & tembak terkunci selama menanam/menjinakkan (`BombSystem.lockFor`, aturan sama di host & klien → 0 koreksi
    prediksi). C4 jatuh = body Rapier DEBRIS, dipungut penyerang ≤ 2.2 u; diam di tempat tak terjangkau → dipindah ke node terdekat;
    pembawa keluar / terputus (online) → C4 TETAP dibawa slotnya yang kini dimainkan bot (keputusan pengguna 2026-12-02; dulu dijatuhkan
    lalu 1 tick kemudian dipungut lagi slot yang sama); AFK = slotnya dimainkan bot, tetap membawa. Ledakan: round(250 × (1 − (r/32)²) × okklusi 3 titik),
    melukai SEMUA orang, tanpa kredit kill (TeamManager: senjata 'c4' tidak dikreditkan); tanam/jinak +200 & statistik plants/defuses.
    Matriks menang (+ keputusan pengguna): meledak/bertahan habis → penyerang; dijinakkan/penyerang habis sebelum tanam/waktu habis →
    bertahan; habis bersamaan → sebelum tanam bertahan, sesudah tanam penyerang. Suara (Recipes c4Keypad/c4Beep/c4DefuseClick/
    c4Explosion), beep makin rapat + LED berkedip, model C4 prosedural (punggung pembawa, lantai, viewmodel).
  - HUD/menu: skor "R# · waktu" → "C4 A 00:32" merah berdenyut, prompt tahan E + bar progres merah-emas, slot "6 C4" pembawa, radar huruf
    A/B + C4 (tertanam semua, jatuh penyerang) + cincin pembawa, banner peran tiap ronde & alasan selesai, killfeed [C4], layar hasil
    kolom Tanam/Jinak; kartu mode di Atur Match & room (memilih Bomb Mission memilih Meridian; map lain → kembali TDM).
  - Peran selalu terlihat (laporan teman pengguna 2026-12-01: "jadi Merah yang bawa bom kadang spawn di tempat Biru"). BUKAN salah spawn
    (skrip lokal pw/bomb_spawncheck.js 4 map × 7 ronde offline + pw/bomb_online_spawn.js klien online: penyerang SELALU di basis penyerang
    & membawa C4) — dulu tukar sisi babak 2 (Merah bertahan dari basis berlabel "Spawn Biru"), peran hanya tampil di banner 5 s. Kini:
    tukar sisi DIHAPUS (keputusan pengguna: Merah selalu menyerang & membawa bom), penanda peran di kotak skor (`.score .role`:
    MENYERANG oranye / BERTAHAN toska — warna PERAN, bukan warna tim), nama area menurut peran di Bomb Mission (`bombZoneName`: Spawn
    Merah → Spawn Penyerang, Spawn Biru → Spawn Bertahan; radar, pesan cepat, callout bot lewat `Game.areaName`).
  - Online: bit perintah `H.USE` (32); host `take()` → `e.bombUse` + kunci; event reliable 'bomb' (`BombNet`, `parseBombNet`) saat berubah
    + tiap 0.5 s; 'mstate' membawa alasan ronde; baris 'stats' + plants/defuses; cadangan pindah host `MatchSave.bomb/carried` + statistik
    12 angka (cadangan lama 10 tetap sah), `BombSystem.restore`.
  - Bot (`game/BombBots.ts`, 4 Hz, host/offline): rencana ronde 40% A / 40% B / 20% split, pembawa → titik tanam & menahan "pakai",
    pengawal & 1 penyusup, bertahan 2-2-1; C4 jatuh → penyerang terdekat memungut; tertanam → penyerang jaga, bertahan merebut & bot
    terdekat menjinakkan (menghadap C4). `TacticalBot.objective/setObjective` (tujuan menggantikan lane saat PATROL; ENGAGE membatalkan).
  - Papan peringkat: `supabase/accounts.sql` + kolom plants/defuses, map 'meridian', mode 'bomb', skor ≤ 125·kill + 50·assist +
    200·(tanam + jinak), `mr_bomb`, papan 'wins_meridian', `submit_match` + p_plants/p_defuses (bawaan 0; versi lama di-drop) — kiriman
    TDM/Eliminasi tetap 17 argumen (cocok dengan fungsi lama sampai pengguna menjalankan ulang SQL; map/mode baru butuh SQL baru).
  - Terukur sebelum denah x2 (Playwright): visual 40 draw call / ±83k segitiga, muat ±400 ms; TDM bot 120 s 64 kill, 0 macet; Bomb Mission bot penuh
    8 ronde (Merah 5–3), tukar sisi ronde 5 benar, bot menanam A & B, menjinakkan, memungut C4; pemain: tombol 6 + klik / tahan E tanam,
    lepas = batal, meledak (musuh 6 u mati), jinak hanya saat menghadap; online 2 jendela: teman menanam lewat USE (0 koreksi), host
    menjinakkan, banner & timer klien benar; 0 error konsol. Skrip lokal (scratchpad, bisa hilang): pw/mv_look.js, mv_stuck.js,
    bomb_bots.js, bomb_player.js, bomb_online.js, bomb_menu.js.

- Map Candi Arunika + Bomb Mission di 2 map (permintaan pengguna 2026-11-28: "buatin 1 map lagi untuk bomb mission dengan ukuran yang
  cukup ... desain gue serahin ke lo, sekreatif mungkin"; desain & layout orisinal Claude, gaya candi Jawa / bata Majapahit):
  - `src/world/maps/arunika/` (layout, nav, colliders, build, index, visual/{textures, materials, sky, emit, nature}); MapId 'arunika' (map ke-5),
    papan "Raja Candi Arunika". Area main 120 × 160 u (43 × 58 m), luar ruang 1 lantai + teras A Y 3 & panggung B 1.5. Utara = dermaga
    sungai (slot 'red' = penyerang babak 1), Selatan = wihara (slot 'blue' = bertahan). Kompleks candi di hutan saat FAJAR.
  - Alur: Pasar Desa (beringin kurung memotong garis pandang tengah) → Gapura candi bentar (lorong tengah + 2 pintu samping) → Pelataran
    Candi Induk (memotong garis pandang gapura ↔ Lorong Biksu) → A-pendek / Lorong Biksu / B-pendek; Jalan Beringin (Barat, gapura runtuh)
    → teras A dari Utara; Gua Air Terjun (Timur, atap batu berlubang) → pendopo B dari Utara; Balai Genta di tengah Lorong Biksu dengan pintu
    samping ke A-pendek & B-pendek (rotasi bertahan / jalur tengah penyerang). Zona A = teras stupa Y 3 (stupa induk + 4 stupa kecil berkisi,
    3 tangga N/E/S, hanya didaki lewat tangga), zona B = pendopo joglo di panggung 1.5 (4 tangga) + 2 kolam teratai. Jarak nav: penyerang → A
    172 u / B 170 u (±15 s lari), bertahan → A 71 / B 65 u. Lane bot TDM `XCFG.bots.lanesArunika` (west .25 / mid .20 / short .25 / east .30),
    graf 128 node / 166 edge (asimetris Utara–Selatan, `levelTol` 1).
  - Spawn: tiap gerbang dibentengi ALING-ALING (tembok penghalang di dalam gerbang); gerbang samping dermaga = candi bentar menjorok 4 u
    (lorong 4 × 6, sekat 3 u di dalam). Garis pandang ke 10 slot dari luar ruang spawn = 0 (test: node nav + grid pijakan 2 u termasuk teras;
    skrip lokal ar/tool.py grid 0.5 u).
  - Collider = visual: bangunan bertingkat = balok menyempit per tingkat (`tiers()`: Candi Induk 6 tingkat sampai ratna 18.5, candi perwara,
    menara gapura (bidang dalam rata), cetiya, reruntuhan); bentuk bulat/miring = `AR_HULLS` convexHull (genta stupa induk & kecil dari profil
    yang SAMA dengan lathe visual, atap pelana rumah, atap joglo 2 lapis) + `bakeOccluders()` untuk bake. Tanggul sungai 1.2 + pembatas
    BARRIER di atasnya (peluru & garis pandang tembus → sungai & jukung terlihat, tanpa bekas peluru melayang).
  - Permukaan baru 'water' (SURFACES[6]; kode pantulan granat 3 bit masih cukup): kolam pantul, 2 kolam teratai & kolam air terjun bisa
    diseberangi (bibir ≤ 0.5 dilangkahi KCC) → langkah cipratan, peluru = percikan di permukaan air (`WATER_LIFT`, tanpa decal — `waterSplash`
    di Ballistics & NetMatch), granat "plung" (Recipes footstep/bounce/impactTick).
  - Bomb Mission di beberapa map: `BOMB_MAP_IDS` / `isBombMap` (maps/types.ts, = map ber-bombSites di registry, dicek test), `pickMap(choice,
    rng, mode)` ("Acak" saat bomb hanya mengundi map bom), Game.play/startRoom: map tanpa zona → map bom pertama (Meridian); Menus Atur Match &
    room: Arunika / Acak tetap saat memilih Bomb Mission, memilih map non-bom → TDM.
  - Visual: tekstur kanvas (andesit berlumut lapis 0.67 u, bata Majapahit, relief sulur & teratai (pita ±1.1 u), genteng, paving berumput,
    tanah hutan, batu tebing berlapis, kulit kayu, daun/rumput alpha (bayangan belang), kisi stupa, air, air terjun, prasasti "CANDI ARUNIKA");
    langit fajar 1 draw call (gradien jingga-lembayung, matahari Timur, awan, 2 gunung api + asap tipis, kabut lembah, burung); matahari TEPAT
    di Timur elevasi ±37° (z = 0 → tidak ada tim yang menghadap matahari di sumbu serang; tembok kompleks 9 u agar jalur samping tidak tenggelam
    bayangan); tebing dipahat MASUK ke collider + semak di lis; beringin (akar napas di dalam collider, tajuk kartu alpha, akar gantung ≥ 5.8),
    kamboja berbunga, kelapa; sungai + jukung + tepi seberang; air terjun jatuh lewat sumur cahaya atap gua; penjor, sesaji, lentera menyala,
    genta perunggu, dwarapala, Buddha; debu pagi + asap dupa & kabut air terjun (visual/smoke.ts, 1 Points, MEDIUM+).
  - Leaderboard: `wins_arunika` + `supabase/accounts.sql` (mr_map, get_leaderboard) — pengguna perlu menjalankan ulang accounts.sql.
  - Kedip hitam (laporan pengguna 2026-11-28 saat main): `pow(basis negatif, 2.0)` di shader langit fajar (asap gunung & kabut lembah)
    = NaN (tak terdefinisi di GLSL) → bloom HIGH menyebar NaN → frame 100% HITAM setiap kamera melewati arah itu. Kini kuadrat = perkalian
    (q·q) & basis pow dijepit ≥ 0. ATURAN shader: jangan pernah pow() dengan basis yang bisa negatif. Uji pw/ar_flicker.js (baca piksel
    tepat setelah render tiap frame ke-3, kamera berputar di 9 titik × 3 pitch): HIGH sebelum 100% hitam di ±18 frame → sesudah 0.
  - Terukur (Playwright, Iris Xe): muat bake ±750 ms (medan ±520), ±80k segitiga statis; MEDIUM TDM 11.1 ms (p95 12.4), draw call rata 133 /
    maks 150, segitiga maks 163k; HIGH 11.1 ms (resolusi dinamis 0.8, draw ±226); LOW 11.1 ms; TDM bot 120 s 24 kill, 0 macet; Bomb Mission bot
    4 lawan 4 (9 ronde, Biru 5–4): C4 ditanam di 8 dari 9 ronde (A 5×, B 3×), kontak pertama median ±12.5 s, tanam
    median ±30 s, ronde 30–58 s (catatan: penyerang bot menang semua ronde — bot bertahan dibagi per zona, penyerang menumpuk);
    online 2 jendela 8/8 (map & mode sama di kedua sisi, teman menanam di A lewat bit USE dengan 0 koreksi, host menjinakkan, banner
    klien); menu & room 8/8; 0 error konsol. Skrip lokal (scratchpad, bisa hilang): pw/ar_look.js,
    ar_stuck.js, ar_bomb_bots.js, ar_bomb_fair.js, ar_online.js, ar_menu.js, ar/tool.py (denah + nav + garis pandang → PNG).
  - Collider = visual & lubang (laporan pengguna 2026-12-01 + tangkapan layar Pasar Desa: "nembak di samping pohon tapi seperti ada lapisan
    bening penghalang"): dulu SEMUA properti = kotak penuh tapak (beringin 3–6 u padahal batang ±0.62 × setengah lebar, kamboja 1.2 × 8 padahal
    batang sampai Y 5) → udara padat 1–2.4 u di samping batang. Sapuan konsistensi kedalaman (skrip lokal pw/map_depth.js <mapId> [langkah
    node] [gaya dilewati] — versi generik pw/ap_depth.js, titik = node nav map) menemukan kelas yang sama di hampir semua properti →
    `layout.arColShape(b)` = SATU sumber bentuk (fungsi *Parts dipakai visual emit.ts/nature.ts DAN collider colliders.ts): pohon (batang
    segi-12 meruncing MENGISI tapak = convexHull — fungsi pelindung & pemotong garis pandang pasar tetap — akar napas menyatu di permukaan,
    banir rendah; kamboja segi-8 sampai Y 5), batu & pilar gua (2 blok bersudut terpotong = 2 hull), tiang pendopo/wihara (umpak + alas
    segi-8 + tiang segi-12 + sunduk), lapak pasar (meja, baki & tumpukan dagangan per petak), sumur (dinding segi-8 sampai muka air + 8 ruas
    bibir + tiang & palang kerekan), gerobak (bak, papan, 2 roda silinder), lentera (alas, tiang, lis, 4 tiang rumah lampu, api, papan, atap
    limas), arca (dwarapala 6 balok; Buddha teratai/pangkuan/badan/kepala/ushnisha), genta (rangka + lathe = hull; profil kini cembung),
    tungku (umpak + lathe cembung), altar (kaki, badan, papan, keranjang, 4 bunga), pilar rebah (silinder sumbu Z + kepala), menara candi
    bentar (3 tingkat menyempit), reruntuhan (badan + ruas gompal), lapik + yasti + chattra + ratna stupa induk (`ratnaPrisms` bersama),
    lapik stupa kecil, pagar teras, kaki & pinakel ratna candi/perwara (`templeParts`), tembok berlis genteng (prisma pelana, `wallCap`).
    Balok data AR_BOXES (pita cover, nav, bake, radar) TIDAK berubah. Properti baru: tulis bentuknya di `arColShape`, jangan kotak penuh.
    Lubang ikut diperbaiki: `roofCap` (lis genteng puncak tembok wihara, spawn Biru & dermaga) keenam mukanya terbalik → `quadOut`/`triOut`
    (emit.ts); atap pelana rumah desa tanpa soffit (dari gang, lis 0.5 u yang menjorok tembus ke langit); bibir sumur terbuka (cincin antara
    muka air & bibir tembus pandang); mulut genta terbuka; `emitGround` dulu melewati petak tanah di bawah SEMUA balok besar → sudut tapak
    pohon/batu jadi lubang ke bawah tanah (kini hanya gaya bertapak penuh `SOLID_FOOT`); roofCap mati di dalam ambang wihara dibuang.
    Terukur (sapuan 64 node × 16 arah, MEDIUM): titik "permukaan terlihat > 0.15 u di belakang muka collider" 480 495 → 286 (−99.9 %), tampilan bertanda 857 → 30;
    sisa = tangga (collider ramp mulus di atas anak tangga visual — sesuai desain GDD) & tepi siluet. Test tests/arunika.test.ts: "pohon:
    collider = batang visual" + "properti: collider = visual" (Raycaster muka depan vs Rapier dari 4 sisi + atas untuk SEMUA balok bergaya
    properti — sampel digeser dari tepi, hanya collider milik target, 4 sinar tetangga ±0.03 u menyaring tepi —, tanah di sudut pohon/batu,
    soffit rumah, lis genteng); kontrol negatif 15/15 (skrip lokal apex/negctl_ar.py + negctl_ar2.py).
  - Tebing batas = pola Lembah Lonceng (keputusan pengguna 2026-12-02, QA #2 MAP-14): data & grid muka batu satu sumber
    `layout.arRockFaces` / `arRockGrid` (visual nature.ts — titik identik bit per bit dengan rumus lama, kecuali takik bibir atas yang kini
    ikut meruncing `AR_ROCK_TAPER` di ujung muka) → collider `colliders.arCliffColliders`: balok tebing utuh BARRIER (gerak & granat
    tidak berubah) + inti STATIC `arRockCore` (AR_ROCK_CORE 1.35 di belakang bidang muka, sepanjang bentang muka, puncak di bawah takik)
    + muka batu trimesh STATIC. Dulu balok STATIC penuh → peluru & bekas peluru 0.6–1.1 u di DEPAN batu (sapuan kedalaman: OUT_W ±433 ribu
    titik / 738 tampilan, OUT_E ±358 ribu / 744 → 0). Ikut diperbaiki: sudut cembung atas BLK_SW (takik beda tinggi = "jendela", sinar
    Rapier kena sisi belakang trimesh), muka bawah payung chattra & dasar ratna stupa induk (dari teras A langit tembus). Sisa sapuan:
    ramp tangga (desain) + 3 tampilan 3–5 piksel di tepi lis tembok. Dijaga tests/arunika.test.ts (sinar ke tiap muka: collider = batu
    ±0.03 u, sudut, inti, kapsul tertahan BARRIER; kontrol negatif: balok penuh → 2 tes gagal).

- Map Lembah Lonceng + Bomb Mission di 3 map (permintaan pengguna 2026-11-29: "map baru lagi ide se-kreatif dan se-epic mungkin, unsur
  christmas dan winter/salju ... layak untuk bomb mission dengan ukuran seperti map candi"; desain & layout orisinal Claude, desa pegunungan
  bersalju di malam Natal):
  - `src/world/maps/lonceng/` (layout, nav, colliders, build, index, visual/{textures, materials, sky, deco, emit, nature, snow}); MapId
    'lonceng' (map ke-6), papan "Raja Lembah Lonceng". Area main 120 × 160 u (= Candi Arunika). Utara = peron stasiun "Ekspres Natal"
    (slot 'red' = penyerang babak 1), Selatan = Pondok Kayu (slot 'blue' = bertahan).
  - Ciri utama: SUNGAI BEKU membelah map (Z 4…16, es Y −3, tebing granit + langkan 1.0 → tepi = 4.0 di atas es, di luar pita §4.4) dengan
    3 jembatan melengkung (geladak Y 3, kolong 5.5 → jalur sungai menerus di bawahnya; Batu di Barat, "Jembatan Lonceng" bergapura lonceng di
    tengah, jembatan kayu beratap di Timur) + 4 tangga sungai berbordes (pintasan diagonal lewat sungai). Tiap pita Z sungai punya
    penghalang setinggi mata (pilar jembatan / tongkang beku / lempeng es 5.6) → tidak ada garis pandang sepanjang sungai (test).
  - Utara: stasiun (2 lorong tiket 8 u + papan jadwal penghalang, gerbang samping bermenara 8 u + papan → garis pandang ke slot = 0),
    kereta uap jadi tembok Utara spawn (collider = visual: gerbong, bogie, ketel/cerobong hull), pasar Natal (piramida Natal penghalang
    tengah, komidi putar hull + kuda hull, kios, rumah roti jahe), Hutan Pinus (lift ski, manusia salju = 3 bola Rapier) & Gelanggang Es
    (papan 1.2, patung es). Selatan: alun-alun dengan POHON NATAL RAKSASA (pot 14 × 14 + 4 rok daun hull sampai ±29 u; memotong garis
    pandang Jembatan Lonceng ↔ Jalan Lilin, test), kandang Natal, deret toko; zona A = KATEDRAL (dalam ruang: pintu Utara/Timur/sakristi,
    pilar, bangku, panggung altar 1.5, langit-langit kayu + kuda-kuda, 3 lampu gantung), menara lonceng 36 u; zona B = panggung kereta luncur
    1.5 beratap (tiang tongkat permen, 4 tangga) + aula Bengkel Sinterklas + nutcracker raksasa; Jalan Lilin + Gang Roti Jahe (A ↔ tengah ↔ B).
  - Jarak jalur graf: penyerang → A 192 u / B 187 u, bertahan → A 82 u / B 72 u (rasio ±2.4× = Candi Arunika). Graf 170 node / 210 edge
    (levelTol 1; es −3 di bawah geladak 3 dipisah lantai). Lane `XCFG.bots.lanesLonceng` (west .25 / mid .25 / river .20 / east .30).
  - Engine umum (kecil): permukaan 'snow' = kode 7 (TERAKHIR yang muat di 3 bit pantulan granat — permukaan berikutnya butuh ubah protokol);
    langkah salju/es (Recipes: 'snow' + 'glass' baru di footstep), es = 'glass'. LightBake `outdoor.lamps` (sumber kanal pantul hangat di
    sekitar lampu, menyebar geodesik; `bounce: 0` = bulan tidak memantul) — map siang identik.
  - Visual: malam Natal (bulan purnama TEPAT di Timur elevasi ±40°, hemi biru + pantul salju), 270 lampu bake (jendela, lentera, tiang lampu,
    pohon, lampu gantung, api unggun), SALJU MENEMPEL = suntikan shader `SNOW_INJ` (muka menghadap atas memutih, ambang berderau) di material
    ber-bake, lampu kelap-kelip ('twinkle': fase per bola lewat uv.x), langit 1 draw call (bintang berkelip, bulan berkawah, aurora Utara,
    Alpen bersalju), salju turun membungkus kamera (Points, tidak turun di ruang beratap), asap cerobong/lokomotif/api unggun.
  - ATURAN NaN (tambahan dari map ini; layar HITAM total di MEDIUM+): (1) shader langit: asin()/acos() wajib dijepit [−1, 1] (normalize bisa
    memberi 1.0000001 di zenit) & atan(0, 0) dihindari; (2) geometri tanpa normal nol — kutub bola/puncak kubah yang kolaps ke satu titik dan
    quad degenerate membuat normalize() = NaN. Jalurnya: NaN di tangkapan CubeCamera → PMREM menyebarkannya ke SELURUH peta lingkungan → semua
    material PBR (termasuk senjata FPS) hitam. Cara cek: lepas `scene.environment` di konsol — kalau layar pulih, cari NaN di scene.
  - Ditemukan & diperbaiki: atap pelana rumah desa Candi Arunika (`gableRoof`) berurutan verteks terbalik (lereng dekat tak tergambar, yang
    terlihat sisi dalam lereng jauh) — kini menghadap keluar.
  - Terukur (Playwright, Iris Xe, 1717 × 965): muat bake ±1.1 s (medan ±0.8 s), ±145k segitiga statis; MEDIUM TDM 11.1 ms (p95 12.3),
    draw call rata 127 / maks 151, segitiga maks ±250k; HIGH 11.2 ms (resolusi dinamis 0.8); LOW 11.1 ms; TDM bot 120 s 21 kill, 0 macet
    (sebelumnya 1 bot terjepit di celah 1.2 u ramp ↔ rok daun pinus → pinus kini ≥ 1.8 u dari dinding atau menempel tebing);
    Bomb Mission bot 4 lawan 4 (8 ronde, Merah 5–3): C4 ditanam di 4 ronde (B 3×,
    A 1×; 1 meledak, 1 dijinakkan), kontak pertama median ±15 s, tanam median ±39 s; penyerang menang 3 ronde, bertahan 5, kedua tim menang
    di kedua sisi (lebih seimbang dari Candi Arunika); online 2 jendela 8/8 (teman menanam di A — dalam katedral — lewat bit USE dengan
    0 koreksi, host menjinakkan, banner klien); menu & room 8/8 (kartu "43 × 58 m", Acak = 6 map); kedip hitam HIGH: 1457 frame dibaca
    sambil memutar kamera di 10 titik → tidak ada frame hitam (terburuk 15% = tebing dalam bayangan bulan, gelap wajar); 0 error konsol.
    Skrip lokal (scratchpad, bisa hilang): pw/ll_look.js, ll_diag.js, ll_diag2.js (uji hipotesis layar hitam), ll_flicker.js, ll_online.js,
    ll_menu.js, ar_stuck.js / ar_bomb_fair.js (param map), ll/render.py (denah + nav + garis pandang; datanya dari test dump sementara
    tests/_lcdump.test.ts yang sudah dihapus — buat ulang bila perlu).
- Map Apex Skyport + Bomb Mission di 4 map (permintaan pengguna 2026-11-30: dokumen pengguna "IDE MAP BARU APEX/Stud Warfare — Blueprint
  Map Apex Skyport.pdf" + 4 gambar Gemini, lokal saja, jangan di-commit; "kalau ada perhitungan/code yang salah langsung perbaiki"; layout
  orisinal pangkalan helipad di puncak pencakar langit di atas lautan awan senja):
  - `src/world/maps/apex/` (layout, nav, colliders, build, index, visual/{textures, materials, emit, sky}); MapId 'apex' (map ke-7), papan
    "Raja Apex Skyport" (`wins_apex`, accounts.sql mr_map + get_leaderboard — pengguna perlu menjalankan ulang accounts.sql).
  - DATA DITULIS DALAM "D2" = koordinat dokumen × 2 di XZ (Merah/Barat −X, Biru/Timur +X, menara +Z, hangar −Z) lalu DIPUTAR +90° di Y:
    `toGame(x, z) = (z, −x)` (Merah Z+, Biru Z−, menara +X game, hangar −X game; putaran bukan cermin). Visual: `geo.pushAt(0,0,0,D2_ROT_Y)`
    sekali di akar Geo → emit.ts menulis semua dalam D2. Nav, spawn, zona, tangga (`AP_D2_STAIRS` → `stairToGame`), hull ikut dikonversi.
  - 3 tier: Hangar Reaktor (zona B) lantai −5, dek 0 (bunker spawn, Helipad A-01 + VTOL, dek pendekat, lorong bawah menara), tier 3 Y 6
    (Menara ATC + Kantor Operasi + Glass Skybridge, ruang bawah 5.4 = dokumen). Area main 120 × 176 u (±43 × 63 m), `floors: 3`,
    `radarFloors [−5, 0, 6]`.
  - Perbaikan atas dokumen (dilaporkan ke pengguna): (1) UKURAN ×2 di XZ, tinggi tetap — 88 × 60 dokumen ≈ Meridian lama yang dinilai "terlalu
    kecil, cepat ketemu musuh, C4 tidak terpakai"; prop tetap ukuran asli, tangga 33.7° → 14–18.4°. (2) High ground dokumen cuma milik Merah
    (ATC di Barat, Biru lari 2× lewat skybridge) → KANTOR OPERASI di ujung Timur skybridge = cermin fungsi ATC (gambar referensi memang ada
    gedung di ujung skybridge). (3) Tumpang-tindih dokumen: dek W/E menimpa dinding & ruang hangar, tangga B_STAIR menembus catwalk (kini
    menyusuri dinding samping hangar, naik ke Utara), ruang di bawah catwalk 4.4 u (karakter 5.0 tersangkut → padat), VTOL_NOSE_ROOF dipisah
    (kokpit hull + atap), kaca ATC 8.4…11.8 menyisakan celah ke atap (kini sampai 12). (4) Edge nav "ATC → helipad lewat kaca pecah"
    mustahil (konsol 2.4 > lompat 1.383 + langkah 0.6) → kaca pecah = jalur tembak saja. (5) Matahari dokumen (+65, 38, +22) setelah putaran
    menyilaukan satu tim → senja TEPAT di sisi hangar (−X game, z = 0, elevasi ±26°): penembak ATC/Kantor menghadap silau. (6) Bomb Mission
    di map simetris: dokumen memajukan bertahan 4 u (0.5 s) → `MapDef.bombSpawnSlots` (baru, `SpawnSystem.slotsOf`: mode bomb memakai slot
    khusus kelompok bila ada) — bertahan ('blue' = kelompok bertahan) muncul di dek Timur; zona B digeser ke sisi bertahan (X −4…18 D2).
    Jarak jalur: penyerang A 126 / B 148 u, bertahan A 71 / B 97 u (±4.5 s lebih dulu; test). (7) Pagar 1.2 + dinding BARRIER keliling Y −6…17.
  - Garis pandang: helipad ×2 & lorong bawah menara awalnya 176 u lurus (terlihat 26.4%, > 60 u 8.5%) → inti lift beton di bawah menara
    (AT/OF_CORE), dermaga (AT/OF_PIER, SB_PIER), tumpukan kargo 5.6 (sudut helipad, dek Barat/Timur Laut, ceruk lorong Utara), unit HVAC di
    tepi Utara, sekat baja catwalk X ±19…21 D2 (catwalk = 3 balkon: Barat/tangga+pintu samping, tengah/celah drop, Timur), kargo setinggi
    kabin di VTOL (garis ramp ↔ pintu samping) → 18.4% / 4.06% (kaca utuh; ukur: grid 4 u, mata 4.4). Hangar punya pintu samping di level
    catwalk (dek pendekat ↔ puncak tangga hangar) selain 3 pintu helipad & 2 terowongan.
  - VTOL: kabin bisa dimasuki (lantai 0.3, ruang dalam 5.2), pintu samping Utara X −2…4 D2 + ramp kargo Timur; kokpit = hull loft 3
    penampang (visual dari titik yang sama), nacelle oktagon (bawah 5.6), sayap 6…6.8; punuk badan atas & boom ekor visual (di atas atap, tak
    terjangkau). Rotor (0.9 rad/s dokumen) & piringan radar ATC = mesh terpisah tanpa bayangan + onBeforeRender (aturan cache bayangan &
    depth prepass). Kaca panoramik 8 panel 80 HP (4 ATC + 4 Kantor) lewat Breakables (tanpa gerbang nav).
  - Zona A = kabin VTOL + landasan di sekitarnya (bot menanam DI DALAM kabin, test vector dokumen §8.2 (2, 0.3, 1) ×2 tetap di kabin), zona B
    = lantai hangar di antara 2 pilar reaktor (oktagon 7.2, Y −5…9.4 menembus skylight). Drop bot satu arah catwalk tengah → matras
    `B_DROP_MAT` (`dropSpec` jalan, lompat 6.5 u, rem), 5 u = 0 damage (batas GDD 7.5).
  - Visual: aspal helipad + marka "H"/A-01 (decal), pelat dek berlian, grating, panel industri, kontainer bergelombang, hazard, layar konsol,
    inti reaktor cyan berdenyut 0.65 Hz (MeshBasic + uTime, tanpa PointLight), fasad gedung di bawah dek, langit senja 1 draw call (awan,
    siluet kota di cakrawala, lautan awan; atan(0,0) dijaga), LAUTAN AWAN = bidang bertekstur Y −22 (menutupi kaki menara jauh & fasad — dulu
    menara tampak melayang) + 48 gumpalan (12 awan × 4) menyembul darinya + 18 menara jauh (InstancedMesh). Bake luar ruang + 95 lampu.
  - Terukur (Playwright, Iris Xe, MEDIUM): muat material ±0.3–0.4 s, bake ±0.6–0.9 s (medan ±0.5–0.74), ±34.7k segitiga statis, ±31 objek;
    TDM bot 150 s: frame p50 11.1 / p95 11.3 / p99 11.5 ms, draw ±139, 46 kill, 0 bot macet, 0 error konsol (frame patah ±0.45 s di detik
    pertama = fenomena match pertama halaman, sama di Lonceng; sebagai map kedua maks 33 ms); 0 program shader baru saat match mulai.
    Bomb Mission bot 8 ronde (Merah 5–3): C4 ditanam 4 ronde (A di kabin 1×, B 3×; 1 dijinakkan), kontak pertama median ±9.5 s, tanam median
    ±31 s, penyerang menang 5 / bertahan 3, kedua tim menang di kedua sisi; slot bertahan maju dipakai di ronde 1 & setelah tukar sisi
    (ronde 5). Online 2 jendela 8/8 (teman menanam di dalam kabin VTOL lewat bit USE, 0 koreksi; host menjinakkan; banner klien).
  - Cek browser lanjutan: kaca GL_A2 pecah setelah 2 peluru M416 (garis pandang ATC → helipad terbuka), K-400 di depan Kantor Operasi
    memecahkan 4 panelnya, reset ronde → utuh; pemain jalan / LOMPAT turun dari celah catwalk → Y −5, HP 100; bot (dropDown 1) memakai drop
    C_C → H_DROP → H_C 3/3 (±2.4 s, HP 100); HIGH TDM 60 s frame p50 11.1 / p95 11.3 ms, draw ±241; LOW 11.1 ms, draw ±103; kedip hitam HIGH:
    1810 frame di 12 titik (kabin, ATC, hangar, cakrawala, …) 0 frame hitam (terburuk 12.6% = senapan + sudut gelap); mode HP Bomb 60 s
    (2 ronde) 11.1 ms; menu & room 9/9 (kartu "Luar ruang · 3 lantai · 43 × 63 m", denah terisi); 0 error konsol.
  - Perbaikan ikut (bug lama, terlihat jelas dengan 8 kartu): grid kartu map room (`.maps.small`, hud.css) dirancang era Steel Yard untuk
    3 kartu + kolom fleksibel info map → sejak map ke-3 tiap kartu ke-4 melebar ±384 px & buram, info map terlempar ke bawah. Kini 4 kolom
    132 px + info map di kolom ke-5 (2 baris); ≤ 760 px tetap 3 kolom + info sebaris; 0 elemen keluar di 700/800/844/932/1366/1920 px.
  - Lubang, muka terbalik & tembok tak terlihat (laporan pengguna 2026-11-30 + 2 tangkapan layar pintu terowongan hangar: "masih ada yang
    bolong-bolong … perbaiki, dan cek bagian lainnya"):
    (1) lantai ambang 2 pintu terowongan (strip 2 u di dalam tebal dinding hangar, D2 X ±46…±48) tanpa collider & visual → bolong ke void:
    `DOOR_FL_W/E` + lantai visual + garis hazard;
    (2) muka berurutan titik terbalik (di-cull dari sisi yang terlihat = tembus pandang): ramp terowongan Timur + garisnya, ramp kargo VTOL +
    hazard, garis hazard melingkar reaktor, ujung hidung, kaca samping kokpit, bevel truk tangki, dan SEKAT KOKPIT di ujung depan kabin VTOL
    (dari dalam kabin tembus ke helipad, padahal hull kokpit menahan gerak & peluru) → helper `quadO` / `triO` di emit.ts (muka PASTI
    menghadap arah `out`); sekat kini berpintu + jendela intip. Muka baru di emit.ts: pakai quadO/triO bila arah tidak jelas dari urutan titik;
    (3) muka yang tidak ada: ambang pintu samping kabin VTOL, tutup segitiga bevel di kedua ujung truk tangki, sisi baji ramp kargo VTOL
    (celah 0…0.3 u di bawah tepinya), inti gelap di dalam barikade bunker (celah 0.04 antar-peti tembus pandang ke ruang slot spawn); cincin
    menyala reaktor dulu terkubur di dalam pilar (Y 9.0…9.15) → di kaki ventilasi;
    (4) collider = visual (aturan Steel Yard): barrier jersey, truk tangki, konsol miring ATC/Kantor & meja supervisor dulu kotak penuh tapak
    → udara padat ≤ 0.38 u di atas lereng barrier, 0.6 u di bevel truk, baji ≤ 0.5 u di atas konsol, 0.2 u di bawah daun meja (peluru/granat
    tertahan di udara, bekas tembakan melayang). Kini `layout.apColShape(D2Box)` (convexHull dari `jerseyProfile` / `truckProfile` / profil
    konsol; meja = 2 balok) dari angka bersama `AP_SHAPE` yang juga dipakai emit.ts; colliders.ts mengganti balok penuh benda-benda itu;
    (5) beton 'conc' bertekstur cor bekisting `castConcreteTex` (tekstur lama berbintik lubang tampak "bolong-bolong"); papan truk tangki
    tertukar ("TEGANGAN TINGGI" ↔ "BAHAN BAKAR", SIGN_UV).
    Diterima (kosmetik / ruang spawn): peti tingkat atas inset 0.08, kerangka IBC (tangki inset 0.12 di dalam sangkar), meja holo & rak senjata
    ruang spawn (collider kotak penuh), 2 monitor di atas meja (tanpa collider), batang pagar miring 0.12 vs collider 0.2.
    Cara cek (skrip lokal scratchpad, bisa hilang): pw/ap_sweep.js (foto 360° 15 titik); pw/ap_leak2.js (langit, awan, lautan awan & menara
    jauh disembunyikan, latar MAGENTA; tiap piksel magenta di-raycast Rapier → collider padat di balik piksel tembus = lubang; kontrol negatif:
    bucket 'conc' disembunyikan → ribuan temuan); pw/ap_depth.js (render ulang jarak permukaan TERLIHAT ke target float, bandingkan sinar
    Rapier tiap 4 px → permukaan > 0.15 u di belakang muka collider (tegak lurus) = muka hilang/terbalik/udara padat walau di belakangnya ada
    objek lain; tepi siluet tanpa collider tetangga & pagar miring diabaikan, sambungan antar-balok tetap diperiksa); keduanya 56 titik ×
    24 arah. Hasil sesudah perbaikan: sapuan kedalaman 230 → 32 tampilan bertanda, semuanya benda yang diterima di atas (area IBC diulang
    sesudah inset 0.05 → 0); sapuan magenta: sisa 236 titik di 41 tampilan HANYA di bibir hull (puncak pilar reaktor, nacelle, ujung ramp
    terowongan) = artefak tepi siluet (piksel campuran; foto dekat: tertutup rapat); 0 error konsol.
    Test permanen tests/apex.test.ts: "tanpa lubang" (ambang pintu terowongan; grid 0.5 u semua tier: void, lantai tak terlihat, lantai visual
    tanpa collider, celah, muka terbalik) + "visual = collider" (Raycaster three muka depan vs Rapier: sekat kokpit, kipas sinar kabin, profil
    barrier, ujung bevel truk, truk/konsol/meja dari 4 sisi + atas, sisi ramp VTOL, sambungan barikade); kontrol negatif 9/9 (tiap perbaikan
    dibalik sementara → test penjaganya gagal; skrip apex/negctl.py).
  - Skrip lokal (scratchpad, bisa hilang): pw/ap_look.js (foto sudut, koordinat D2), ap_online.js, ap_bombspawn.js, ap_checks.js (kaca, drop
    pemain & bot), ap_flicker.js [preset] apex, ap_menu.js, ap_roomcards.js / ap_roomcards_m.js, ar_bomb_fair.js [menit] [skala] apex,
    qa_play.js <preset> apex:tdm:150 [mobile], ap_sweep.js, ap_leak2.js, ap_depth.js [filter] [bucket-kontrol-negatif], ap_tunnel.js;
    apex/negctl.py (kontrol negatif test lubang); apex/render.py (denah + nav per tier → PNG; dump dari test sementara tests/_apdump.test.ts
    yang sudah dihapus — buat ulang bila perlu), tests/_aplos.test.ts sementara (statistik garis pandang).

- Map Boston (permintaan pengguna 2026-11-26; dokumen pengguna "IDE MAP BARU/Stud Warfare — Blueprint Map Boston.pdf" + 4 gambar Gemini,
  lokal saja, jangan di-commit; adaptasi lantai 3 & 4 kantor pengguna sendiri — layout orisinal, bukan replika map game lain):
  - `src/world/maps/boston/`: `layout.ts` (data ditulis dalam koordinat DOKUMEN — Utara = +Z, Biru L4 di Utara — lalu DIPUTAR 180°
    `rot(x, z) = (−x, −z)` agar Biru di Z negatif; putaran, bukan cermin, menjaga arah tangga L), `nav.ts` (graf asimetris, 99 node /
    134 edge / 1 drop, lane XCFG.bots.lanesBoston veranda .35 / lounge .30 / flank .20 / sofa .15 = angka dokumen, rute S/N terpisah),
    `colliders.ts` (balok + ramp convexHull + pagar miring + pembatas BARRIER), `build.ts` (Geo Steel Yard per bucket → 16 bucket =
    16 draw call statis; bake INDOOR: jendela L3 + sisi teras L4 + lampu plafon), `visual/` (textures: tegel putih, tegel motif vintage
    bintang-bunga #C8BEB0/#5E574F, karpet, plester, marmer, loker motif wajik, krey bambu ber-alpha, kain, panorama kota; materials;
    emit: semua rupa dari gaya balok 'o_*' + tangga, lampu, 4 cincin tanaman gantung, teralis & krey Veranda, papan "BOSTON", aksen tim,
    fasad luar, silinder latar kota).
  - Penyesuaian atas dokumen (dokumen sendiri meminta diperbaiki): Tangga Cokelat digeser 1 u ke Utara (koridor kaki tangga 2.2 → 3.2 u);
    node dokumen L3_GL_N_W/N_E jatuh DI DALAM meja → graf dibuat ulang (semua edge lolos sapuan kapsul 0.85 u + raycast lutut/dada/kepala);
    barikade spawn diatur ulang sampai 0 garis pandang dari node luar ke 20 slot (Biru: barikade sepanjang kaca Timur = "kantong" pintu
    Veranda, barikade di depan pintu Selatan & Barat; Merah: garis barikade utuh z −24…−25.5 + lemari di pintu samping); 10 slot/tim
    (dokumen 5); kolom putih L3, resepsionis, pot, meja kerja Ruang Kaca, pantry Barat, kios & pot Veranda, ruang utilitas tertutup di
    ujung koridor Barat; cincin tanaman ke-2 digeser & diperkecil (menembus kolom); hemisfer tanah #B9AD9A (dokumen #5A4634 membuat
    plafon cokelat gelap).
  - Infrastruktur baru (umum): `Stair` arah X + tinggi kaki/puncak (`alongX`, `yFoot/yTop`, `stairFrame`, `stairHeightAt`) dipakai
    LightBake/Minimap/MapThumb; grup tabrakan `BARRIER` (menahan karakter/granat/benda lepas, peluru & LOS tembus — pagar teras);
    permukaan `'glass'` (SURFACES[5], langkah & tumbukan berdenting); NavGraph asimetris (`NavTemplate.asym.side`) + edge bergerbang
    (`setGate`, dilewati `validate`); LightBake indoor `lamps` + `windowSun` + kekuatan jendela `v`; `MapDef.breakables` →
    `world/Breakables.ts` (host/offline menghitung HP; `Ballistics` → `bulletHit`, K-400 → `explosion` (titik terdekat panel, LOS,
    ≤ jari-jari ledak); pecah = collider.setEnabled(false), mesh hilang, gerbang nav, serpihan `vfx.chips`, `vfx.clearDecalsIn`, event
    'glass:break' → suara `R.glassBreak` & host `{e:'glass', i}`; ronde/match baru → reset; `MatchSave.glass` (opsional, divalidasi)
    + `applySaveEntities`); `MapDef.dropSpec` (TacticalBot: lompat drop per balok pendaratan, BH tetap rak A/B); `MapDef.radarFloors`
    (Minimap satu gambar per lantai, dipilih dari tinggi fokus); `MapDef.props.items` → Props multi-jenis (`world/propKinds.ts`:
    laptop/tumbler/kursi; satu InstancedMesh per jenis, buku Brick Hall identik); `mapFacts` tidak menghitung bordes (Y 5) sebagai lantai.
  - Terukur (Playwright, Iris Xe): muat ±1.2 s (bake 80 ms); 52k segitiga statis, 130 collider; MEDIUM TDM 11.1 ms (p95 12.1), draw call
    rata 106 / maks 130, segitiga maks 109k; HIGH 11.2 ms (resolusi dinamis 0.9, draw call ±208); bot TDM 60 s: 25 kill (12–13),
    0 macet, 0 keluar map, pindah lantai lewat kedua tangga; drop bot: lompat pagar void (puncak y 11.4) → kabinet y 4 → lantai, HP 100;
    kaca: 2 peluru M416 → pecah + gerbang g2, granat dekat → pecah, reset ronde → utuh; online 2 jendela: room map Boston → klien
    preload, kaca pecah di host → pecah di klien (collider mati), cadangan `glass: [1]`; menu: kartu Boston + denah mini; 0 error konsol.
    Skrip lokal (scratchpad, bisa hilang): pw/bos_look.js, bos_bots.js, bos_glass.js, bos_drop.js, bos_perf.js, bos_online.js, bos_menu.js.
  - Belum: bot tidak menembak kaca dengan sengaja untuk membuka jalan (dokumen opsional); krey bambu hanya visual (tanpa collider
    sama sekali — sesuai dokumen "peluru tembus").

- Redaksional menyeluruh (permintaan pengguna 2026-12-02: "tulisan yang masih kurang / jelek / harusnya tidak ditampilkan"; keputusan
  pengguna: bahasa Indonesia + istilah game lazim, medali bahasa Inggris, tombol tanpa emoji, nama game cukup "STUD WARFARE", teks boot
  "Memuat fisika & membangun map…" → animasi). ATURAN untuk teks baru (PC & HP):
  - Sapaan "kamu". Istilah game lazim tetap Inggris (Kill, Headshot, Assist, Loadout, Room, Host, Respawn, Killcam, ADS, Sprint, Reload,
    TDM, Bomb Mission). Medali SEMUA Inggris (FIRST BLOOD, HEADSHOT, DOUBLE/TRIPLE/MULTI/MEGA KILL, KILLING SPREE, RAMPAGE, UNSTOPPABLE,
    GODLIKE, BEATDOWN = popor F, BLADE MASTER = senjata jarak dekat, GRENADE KILL = K-400; popup "Flash Assist"). Nama papan peringkat
    (Ahli Pisau, Raja Granat, Si Penyilau, …) tetap Indonesia — papan, bukan medali.
  - Tanpa emoji di tombol / label / status; simbol polos boleh (✓ × ✕ · — … → ★ ◎ ● ½ ⅓). Ikon UI = CSS: bar bicara `.slot .talk`
    (3 batang), speaker bisukan `.mute .spk` (dibisukan = × merah), titik bicara HUD `.vtalk div::before`, tag `.dev-ic` "HP".
  - Aktif / Nonaktif (bukan On/Off); "detik" (bukan "s") di kalimat, prompt & hitung mundur tanam/jinak; jarak ke pemain dalam METER
    (1 u = 0.36 m, `XCFG.killcam.unitToMeter`; peran kartu senjata ikut); elipsis "…"; tanpa jargon pengembang (GDD, build, SQL, satuan u,
    "dummy" → "Target"). Nama tombol dari binds (`keyLabel`) / perangkat — HP: nama tombol sentuh (TEMBAK, ADS, TANAM, JINAK, MIC,
    "ketuk slot C4"), HP tidak punya voice ke semua (MIC = tim). Jangan menulis huruf tombol mati di teks.
  - Teks khusus pengembang (+ Teman simulasi & penjelasannya, petunjuk SQL / env Supabase) hanya lewat `core/debugGate.DEBUG`; pengguna
    biasa melihat pesan umum ("… sedang tidak tersedia").
  - Nama "Stud Warfare" (title, manifest, judul menu tanpa subjudul BRICK HALL; repo GitHub tetap). Layar memuat `#loading` (index.html):
    judul + 4 balok stud melompat (`.ld-bricks`, CSS murni, prefers-reduced-motion = berkedip) + nama map saat ganti map (`.ld-sub`,
    `Game.showMapLoading`, aria-label "Memuat <map>"); boot gagal → kelas `failed` + pesan ramah + detail error kecil (main.ts).
  - TIDAK diubah: nama senjata / map / skin / karakter / mode, format skor GDD §13 ("BIRU 12 — 9 MERAH · 07:32"), "Respawn dalam N..." &
    "Terlindungi" (literal GDD §13), ikon headshot killfeed ◎, overlay F3, panel debug, deskripsi map, teks kotak hitam (tests/blackbox.test.ts).
  - Ikut diperbaiki (tampilan): kartu "Dibunuh oleh" di HP menimpa "Respawn dalam N..." (kartu 26%, pesan 34%) → kartu di atas baris
    pesan; label kecil tombol menu (`small.bsub`) tidak terpotong di tengah nama map; nama optik tidak dobel di nama senjata panel amunisi
    (sudah di baris meta); target Latihan bernomor per jenis ("Target 1…", "Target Gerak 1…"; dulu "Dummy" memakai indeks semua target);
    deskripsi papan mingguan ". Reset Senin 00:00 WIB (N hari lagi)." (dulu ". · reset …"); ping room tinggi = merah tanpa ikon ⚠.
  - Cara cek (skrip lokal scratchpad, bisa hilang): pw/text_sweep.js <outdir> <tag> [port] (env ONLY=pc|hp; 73 layar — menu, semua tab,
    room + teman HP tiruan, loadout, akun, HUD 4 mode, papan skor, pesan cepat, pause, kartu mati, killcam, hasil, layar memuat; foto
    + teks terlihat per layar ke <tag>_texts.md), pw/fix_check.js, pw/talk_check.js (stub `menus.updateTalking` agar kelas .on bertahan),
    copy/sheet.py (lembar kontak).

- Watermark langit "SIDABUTAR™" (permintaan pengguna 2026-12-02 + tangkapan layar Lembah Lonceng berkotak merah di langit; dari 3 mockup
  pengguna memilih gaya B = emas berpendar, SATU tulisan, hanya di langit, semua 7 map). Angka di `XCFG.skyMark`, kode `world/SkyMark.ts`.
  - Tampilan: tekstur kanvas 2048 × 512 dilukis SEKALI (font display game `canvasFont`, huruf berjarak + ™ kecil rata atas): pendar luar
    jingga & dalam kuning (shadowBlur), garis tepi gelap tipis (terbaca di langit siang), inti gradien emas atas → tembaga, tepi kanvas
    memudar. Pendar DILUKIS (inti di bawah ambang bloom) → sama di semua preset; kilau miring menyapu huruf tiap 7 s + pendar "bernapas".
  - Mekanisme: 1 mesh (1 draw call, ShaderMaterial sendiri, transparan, depthWrite false) di `engine.scene` — DI LUAR `ctx.map.group`
    (aturan cache bayangan & depth prepass), dibuat sekali di konstruktor Game, `place(def.skyMark)` di loadMap. Bawaan = di TAK HINGGA:
    shader hanya memakai rotasi view (`mat3(viewMatrix)`) + `p.xyww` (kedalaman far) → tidak ikut bergerak saat pemain berjalan (seperti
    bulan), semua benda menutupinya, di map dalam ruang hanya terlihat lewat skylight. renderOrder −1000 (`SKY_MARK_ORDER`) = transparan
    PERTAMA → kaca skylight, salju, debu & asap tergambar di depannya. Tanpa kabut, bayangan, raycast; matriks objek berskala 0 → render
    dengan material override (pass normal GTAO ULTRA, Engine.warmDraw) = segitiga degenerate (tanpa AO palsu di langit). Disembunyikan saat
    `Game.captureEnvironment` (peta lingkungan tidak memantulkan tulisan).
  - Bawaan: az 0 (Utara = +Z, az diukur dari +Z ke +X), elevasi 58°, lebar TULISAN 58° — dari kotak merah pengguna (rekonstruksi pitch
    ±45°). Map luar ruang (Steel Yard, Candi Arunika, Lembah Lonceng, Apex) memakai bawaan: matahari / bulan semuanya di Timur/Barat
    (z = 0) → tulisan ≥ 15° darinya (test). Terlihat saat menengadah ≳ 15–20° ke Utara (pandangan lurus tidak terganggu).
  - Per map (`MapDef.skyMark` {az, el, width, dist}): Brick Hall width 20 (lewat 6 skylight Y 28; dari kedua jembatan & lantai bawah
    rotunda), Meridian width 24 (lewat 14 skylight Y 16), Boston az −90 el 18 width 40 dist 130 (langit hanya terlihat ke −X: jendela L3 &
    Veranda L4; `dist` = jarak NYATA dengan kedalaman sungguhan karena silinder panorama kota R 200 `BOS_PANORAMA` menulis kedalaman —
    bidang tulisan dicek ≥ 10 u di depan silinder dari tiap sudut batas map).
  - Meridian: "langit" skylight dulu quad emisif OPAQUE (bucket 'glow') yang menulis kedalaman di depan tulisan → kini bucket 'skyfar' =
    `farDepth(MeshBasic)` (kedalaman far lewat onBeforeCompile, kunci program 'mvSkyFar'), renderOrder 1000 (opaque terakhir: hanya mengisi
    piksel kosong), depthWrite false, tanpa bake/bayangan (MV_NO_BAKE / MV_NO_CAST) → tulisan tergambar di atasnya.
  - ATURAN: (1) map baru dengan langit berupa benda opaque yang menulis kedalaman (bidang skylight, kubah, silinder panorama) → pakai
    `farDepth` atau `MapDef.skyMark.dist`, kalau tidak tulisan tertutup. (2) Benda transparan baru harus renderOrder > −1000. (3) Render
    scene tambahan yang tidak boleh memuat tulisan (tangkapan CubeCamera dll.) → sembunyikan `skyMark.mesh`. (4) Shader: tanpa pow()
    berbasis negatif (aturan NaN Arunika/Lonceng).
  - Terukur (browser, HIGH): 7 map terbaca, Lonceng ketutup pohon Natal raksasa dari sebagian posisi (benar: benda di depan menutupi),
    BH dari jembatan lewat skylight, Meridian lewat skylight (sesudah 'skyfar'), Boston lewat jendela L3; ULTRA (Lonceng, Arunika,
    Meridian) tanpa halo GTAO; 0 error konsol. Belum dicek di browser: LOW/MEDIUM, mode HP, warna akhir di Boston (dist 130) & BH (width 20)
    — dev server sempat dimatikan sistem karena RAM. Skrip lokal (scratchpad, bisa hilang): pw/sky_look.js <preset> <maps> [w h] [mobile],
    pw/sky_calib.js. Dijaga tests/skyMark.test.ts (basis & arah baca, lebar sudut, urutan muka, penempatan semua map, jarak dari matahari/
    bulan, garis pandang Rapier lewat skylight BH 4 / Meridian 5 dari titik jalan bot, Boston di depan panorama, farDepth).

## Status
- Fase selesai: 0–8 (MVP lengkap) + fitur pasca-MVP di atas.
- Verifikasi otomatis: 1220 test Vitest / 63 file (test vector §16.1, validator map/nav v2 + spawn 2 lantai + atap ruang bawah, rebind/settings/
  Eliminasi/medali, garis bidik ADS, tempo gerak/pegas/arah langkah, slot senjata/migrasi tombol/pisau/buang-ambil, keyframe pisau, kunci mouse/alt-tab/controller, crosshair kustom, bake cahaya,
  kehalusan frame/interpolasi fisika/material viewmodel, resolusi dinamis sadar refresh/batas FPS, room/lobby, codec jaringan/antrean
  perintah/interpolasi/validasi pesan host, multi-map (tests/maps.test.ts: tiap MapDef), Steel Yard (tests/steelyard.test.ts, Rapier:
  denah, cermin, collider, nav + validate, lane, garis pandang, permukaan, latar luar pagar, collider ↔ visual, pantulan granat),
  pilihan map room/NetStart, antrean pesan klien saat memuat map (HoldQueue), Props/collider dilepas saat ganti map, bot manusiawi
  (tests/botAim.test.ts: profil sentakan/kelewatan/pelacakan/rencana ulang, reaksi, near-miss, perkiraan arah, callout;
  tests/botTactics.test.ts: cover, posisi tempur, kabur granat di collider Rapier SY & BH), kotak hitam & sebab sesi berakhir
  (tests/blackbox.test.ts), pintasan browser saat bermain (tests/input.test.ts), pindah host / cadangan / klaim / tiket
  (tests/migration.test.ts), chat teks / tombol chat / allTalk (tests/chat.test.ts), voice: aturan dengar, kurva jarak, paket, routing
  host (tests/voice.test.ts), Boston (tests/boston.test.ts: denah & pita tinggi cover, spawn 10/tim tanpa garis pandang dari luar,
  nav asimetris + gerbang kaca + validate, tangga/ramp Rapier, keseimbangan jarak kontak, drop aman, permukaan, 64 benda kantor,
  runtime Breakables, cadangan kaca), flashbang: kekuatan/durasi/slot 4/perintah/cadangan (tests/flash.test.ts), karakter Venny: varian di settings/room/'start'/
  cadangan, bot tanpa Venny (tests/variants.test.ts), ekspansi senjata: angka dokumen batch 1–3, kalibrasi pola pellet, reload selongsong,
  bolt, dua senjata api, migrasi tombol v3, loadout/protokol, garis bidik 30 model, jarak dekat (tests/weaponsX.test.ts), lemparan 34 u/s & garis
  lintasan = body Rapier (lantai/dinding/grup tabrakan/sumbu habis/jarak lempar/rumus balistik bot), flash pelempar × 0.5, setelan nadeArc
  (tests/throw.test.ts), akun & leaderboard: aturan murni + cermin SQL (tests/accounts.test.ts) & keamanan SQL di Postgres asli PGlite
  (tests/accountsSql.test.ts), kehalusan lari: lantai datar tanpa macet, tangga Boston naik/turun konstan, batas udara saat lepas
  tanah, rekan setim tembus / musuh menahan (tests/runSmooth.test.ts), tipografi: CSS = TS, font sistem saja (tests/fonts.test.ts), bintang kill: nyawa/mati/ronde/lanjut match, aturan event kill,
  maks 10 + "+N", bentuk bintang, setelan (tests/killStars.test.ts), Meridian Vault: balok tanpa tumpang-tindih, pita cover, tangga,
  lubang tertutup, spawn & zona bom, nav (node bebas, pijakan, edge, validate, nearest per lantai, lane), garis pandang spawn = 0
  (tests/meridian.test.ts), Bomb Mission: test vector dokumen §8.3, matriks menang, giliran pembawa, syarat jinak, BombNet, cadangan,
  mode/setelan/tombol 6 (tests/bombMission.test.ts), kamera menonton mengitari rekan / tampilan mata / badan disembunyikan saat
  lengan TPS pendek, collider Rapier Meridian (tests/specCam.test.ts), 10 karakter operator: id/nama, benih atlas, warna lengan FPS,
  settings/room/pesan mulai/cadangan, bot tanpa operator (tests/variants.test.ts), Candi Arunika: balok tanpa tumpang-tindih, pita cover
  (+ genta hull), tangga, teras hanya lewat tangga, kolam bisa diseberangi, pembatas sungai, spawn & zona, jarak tempuh, nav, garis pandang
  spawn = 0 (node + grid 2 u), permukaan air, collider = visual (pohon & semua properti), lis genteng / soffit / tanah tanpa lubang (tests/arunika.test.ts), Lembah Lonceng: balok tanpa tumpang-tindih, pita cover relatif
  4 lantai (sungai −3 / tanah / panggung / geladak), tepi parit + langkan = 4.0, ramp & tangga, kolong jembatan ≥ 5.5 di atas es, spawn &
  zona (A beratap), jarak tempuh, nav (es di bawah geladak dipisah lantai), garis pandang spawn = 0, pohon Natal memotong garis tengah,
  tiap pita sungai terhalang, permukaan salju/es (tests/lonceng.test.ts), Bomb Mission di 3 map + "Acak" bom (tests/bombMission.test.ts), optimasi render identik piksel: kotak
  kotor peta bayangan, culling pelempar konservatif (1500 posisi acak vs kebenaran kasar), proksi depth prepass & kunci program,
  pola shader ekor pasca-proses gabungan (tests/renderOpt.test.ts), mode HP: joystick / lari / kunci lari, gyro: sumbu rotationRate
  sesuai spesifikasi (regresi video iPhone: mengangguk = atas-bawah saja, putar = kiri-kanan saja), semua orientasi layar, ruang pemain
  (HP tegak/miring/datar, setir), tanda gravitasi dipelajari (spesifikasi & terbalik), window.orientation menang atas
  screen.orientation.angle, Gyro tiruan (izin iPhone / integrasi / jeda / kalibrasi), tata letak tombol (semua 18 item, rentang ukuran,
  3 template + migrasi setelan lama, joystick tetap, gaya HUD area aman), deteksi perangkat, aim assist, setelan, tanda 📱 room
  (tests/mobile.test.ts), rute patroli bot dilanjutkan dari posisi (tests/botRoute.test.ts), Apex Skyport: putaran D2 → game, balok tanpa
  tumpang-tindih, pita cover 4 lantai (hangar/dek/kabin/menara), ramp & tangga, ruang bawah menara 5.4, drop catwalk 5 u, kabin VTOL 5.2 &
  pintu/ramp tembus, hangar tertutup + skylight, kaca 80 HP, spawn TDM & slot bertahan Bomb, zona A/B + test vector dokumen, rasio jarak
  Bomb, nav (node bebas, edge selebar kapsul, validate, nearest per lantai, lane + cermin rute), garis pandang spawn = 0 (node + grid 2 u
  semua tier), permukaan, tanpa lubang (ambang pintu terowongan, grid lantai semua tier, muka terbalik) & visual = collider (sekat kokpit,
  kabin, barrier, truk, konsol, meja, ramp VTOL, barikade) (tests/apex.test.ts), Bomb Mission di 4 map, klik cepat / penyangga klik /
  sprint-ke-tembak / niat ADS menghentikan sprint (tests/clickInput.test.ts), Merah selalu menyerang & nama area menurut peran
  (tests/bombMission.test.ts), Steel Yard collider game = visual untuk mobil/spool/drum/ban & daun pintu + garis pandang spawn dengan collider
  game (tests/steelyardShapes.test.ts), pagar semua map tembus di celah + furnitur Boston + pegangan tangga miring Boston/Apex = balok
  visual (tests/rails.test.ts), properti Lonceng = visual +
  sungai tanpa garis pandang di semua pita 0.1 u (tests/loncengShapes.test.ts), QA #2: pijakan/anti panjat (tests/climb.test.ts), alur game
  murni (tests/gameFlow.test.ts), loop tahan exception (tests/gameLoop.test.ts), epoch/tag tembakan/jatah perintah/validasi data host
  (tests/netcode.test.ts), animasi reload realistis (tests/reloadAnim.test.ts), sesi room aman (tests/session.test.ts), hasil match beku & god offline (tests/teamRules.test.ts), UI/reset
  setelan/prompt (tests/uiQa.test.ts), buang/ambil senjata + skin ikut (tests/weaponDrops.test.ts), node awal jalur bot (tests/botTactics.test.ts),
  skin senjata: 24 skin, skin tetap semua benda, bot deterministik per seed, pungutan, atribut cat model, satu program shader (tests/weaponSkins.test.ts),
  watermark langit SIDABUTAR™: arah baca, penempatan 7 map, jauh dari matahari/bulan, terlihat lewat skylight BH/Meridian (Rapier), Boston di depan
  panorama (tests/skyMark.test.ts), optimasi grafis O-01…O-11: peta bayangan R8, clear dobel, rentang pool efek, grid bake dilepas, sidik
  pemanasan, saklar prepass & status F3 (tests/gfxOpt.test.ts), AO R16F, viewmodel berkotak, komposit bloom di Output + emulasi blend
  (tests/postfx.test.ts), culling potongan map: kotak, frustum, rentang = kebenaran kasar, multi-draw, jalur biasa, bukti float32,
  penjaga sumber suntikan (tests/chunkCull.test.ts)) hijau;
  typecheck & build hijau;
  di browser (slot senjata): 1/2/3/Q/scroll, tebas 45 & tusuk belakang membunuh dummy, lari pisau 8.91/12.62 u/s (×1.10), buang → jatuh &
  diam di lantai, ambil/tukar menjaga isi magazine, musuh tidak bisa mengambil, respawn kembali ke loadout pilihan, bot granat tetap normal;
  di browser: TDM/Eliminasi/Latihan berjalan 0 error konsol; killcam → respawn 4 s; menonton rekan; gamepad tiruan (gerak/bidik/tembak/pause/menu);
  map v2 (TDM, Iris Xe): frame median 11.1 ms (p95 13.1), draw call rata-rata 106 / maks 121, tris maks ±45k;
  Steel Yard: TDM/Eliminasi/Latihan, semua preset, ganti map tanpa reload, room online 2 jendela — lihat "Multi-map & Steel Yard".
- Belum diverifikasi di perangkat acuan: prosedur 16.3 (Stress Test, panel ` → "Stress Test") di laptop Iris Xe; rasa mouse/gamepad asli.
- Sapuan "dinding tak terlihat" (pw/map_depth.js <map> 4 + pw/depth_agg.js <map>, 2026-12-01; pindai dari SALINAN commit lewat
  `git worktree` + server Vite port lain agar edit tidak memuat ulang halaman pindai): semua 7 map dipindai. Arunika, Steel Yard, Apex —
  lihat bagiannya. Brick Hall: pagar (lihat "Pagar berjeruji" di Keputusan implementasi). Boston (`layout.bosColShape`, SATU sumber
  dengan visual/emit.ts): set sofa (balok 2.4 penuh menutupi dudukan & meja), meja marmer (kaki panel masuk 0.3), rak TV, H-beam (sisi
  terbuka), dinding kaca (collider 0.4 tebal, kaca 0.08 → kini rangka + panel kaca tipis), pot tanaman (tutup 0.2 di atas tanah), pagar
  jeruji, pegangan tangga miring (collider ±0.1 TEGAK = 2× visual; kini `shared.beamCollider` = balok visual `BOS_HANDRAIL` 0.12 × 0.1,
  Apex `AP_SHAPE.handrail` juga), pagar kaca Void (celah 0.08 di bawah kaca → jepit dasar logam). ATURAN: balok miring panjang-tipis
  = kotak berputar (`beamCollider`), BUKAN convexHull — sinar Rapier ke hull panjang-tipis meleset sampai ±0.02 u di luar permukaan
  (toleransi GJK; terukur di pegangan 9 u), kotak eksak. Meridian (`layout.mvColShape`): pilar marmer (batang masuk 0.15), meja, pintu brankas bundar (dulu persegi 6.2 — sudut padat),
  barikade papan Spawn Merah (inti masuk 0.15 + tiang + papan selang-seling); plafon = `mvCeilParts` (pelat berlubang + kaca 16.7, kisi,
  bingkai emas; dulu balok penuh 16 → di bawah 14 skylight peluru/granat tertahan 0.7 u di bawah kaca) dengan garis potong petak di tepi
  skylight `mvCeilCuts` (Atrium B x 35/43/49/57 tidak sejajar grid 2 u: dulu petak plafon menutup 1 u tepi bukaan, bingkai emas 1 u di luar
  bukaan → kini bukaan 8 × 8 pas bingkai); lantai hanya dilewati di bawah dinding/massa (dulu di bawah semua balok → celah tembus ke bawah
  lantai di kaki peti yang mundur 0.09). Lonceng (`layout.lcColShape`, angka = visual/emit.ts, rng visual ditiru):
  kolom katedral & tiang tongkat permen (prisma), kios (balok padat ±1 u di atas konter), piramida Natal tingkat 2+ (terbuka), pilar
  jembatan (bertanjung; tutup atas pemecah arus dulu terbuka), tumpukan kayu, patung es, pot pohon raksasa (+ kado), deretan cemara,
  tongkang, lempeng es, kado, gerobak, air terjun beku (tiang es dari rng visual), kereta luncur (siluet cekung = 4 potong cembung
  `lcSleighProfile` + lari + lis + karung + kado), ruang lonceng terbuka ST_CLOCK_2 & CT_2; tebing batas = muka batu TRIMESH dari grid
  visual yang sama (`lcRockFaces` / `lcRockGrid`) + balok BARRIER utuh + inti STATIC 1.35 di belakang pahatan (`cliffColliders`; dulu batu
  terlihat 0.3…1.2 u di belakang balok — ±1.2 juta titik sapuan; inti hanya sepanjang muka batu: pojok OUT_S di atas BLK = langit);
  atap katedral = 2 baji + 2 ujung pelana + kuda-kuda + balok bubungan
  (`lcCathRoofParts`; dulu hull pejal berdasar rata Y 12 = "plafon bening" sampai 8 u di bawah langit-langit kayu di zona A); hull lonceng
  per pasang cincin (`bellHulls`; profil tidak cembung); bangku & mimbar katedral (zona A), peti 2 tingkat, rusa, nutcracker, konveyor
  (+ kado), bogie kereta, tongkat permen panggung B (ruas berfase), kuda komidi putar (`LC_HORSE_PARTS` / `lcHorse`: kotak hull =
  BARRIER, badan/kepala/kaki/tiang = STATIC); SEMUA atap pelana kini punya soffit (muka bawah hull; dulu atap = selembar quad → lis
  menjorok & langit-langit kios/peron/kanopi B tembus ke langit; katedral: soffit hanya di atas dinding, ruang dalam pakai langit-langit
  kayu). Atap Jembatan Kayu (gableZ) dulu digambar lewat cabang sumbu X → kedua lereng & pelana menghadap ke dalam = atap tak terlihat
  dari luar. DULU TANPA VISUAL (collider saja): lonceng gapura Jembatan Lonceng (lonceng tak
  terlihat menggantung 5.3 u di atas geladak jembatan utama) & api unggun Spawn Biru → kini digambar (= hull). Lubang: pangkal ramp
  jembatan di tepi sungai terbuka (6 ramp), dinding ujung sungai Timur + gorong-gorong menghadap ke luar (tembus pandang), mulut lonceng
  terbuka. Visual diubah: tiang kios dulu MELAYANG 0.95 u di atas konter; penghalang garis pandang sungai
  (desain: tiap pita Z terhalang setinggi mata) dulu sebagian tak terlihat → kabin tongkang selebar lambung & lempeng es inti setinggi
  penuh (visual = collider, sungai tetap bukan jalur sniper). Dibiarkan: tangga (ramp mulus di atas anak tangga — desain GDD), dinding
  kontainer bergelombang SY ±0.3 u, ceruk plafon Brick Hall Y 28 (tak terjangkau). Hasil sapuan (tampilan bertanda, 1 node tiap 4):
  Brick Hall 350 → 42 (sisa = ramp tangga), Boston 291 → 0, Meridian 283 → 5 (ramp), Lonceng 517 → 345 tampilan / titik 1.58 juta →
  24 ribu (sisa kecil: ramp & tepi siluet, lis fasad stasiun ±0.8, lampu); dijaga tests/rails.test.ts,
  tests/loncengShapes.test.ts (tebing, katedral, lonceng, api unggun, ramp, ujung sungai, soffit, atap jembatan kayu, kuda), tests/meridian.test.ts
  (skylight, barikade); kontrol negatif 11/11 + 8/8 (skrip lokal negctl_round2.py / negctl_round3.py).
- Uji otomatis tanpa pointer lock: http://localhost:5173/?autostart=1 (atau =elim / =practice) + `&map=steelyard|brickhall`
  (dev server: alat uji selalu aktif; BUILD PRODUKSI / situs live / vite preview WAJIB `&debug=1` untuk __game, ?autostart, panel `,
  ?signal=local & ?netlag — core/debugGate)
  (+ `&mobile=1` = paksa mode HP; sentuhan lewat CDP Input.dispatchTouchEvent, konteks Playwright isMobile + hasTouch);
  window.__ctx / window.__game tersedia (`__game.prepareMap(id)` ganti map di menu, `__game.mapId`). Catatan: Mulai room menyimpan aturan
  room (termasuk map) ke settings → setelah uji room, `?autostart` tanpa `&map=` bisa memuat map lain.
- Uji online 2 jendela (Playwright, same context): host `?signal=local` → `window.open(url + '&popup=1')` untuk klien (tab terpisah tidak
  jalan — rAF tab tersembunyi berhenti); `__game.autoTest = true` + `Object.defineProperty(__game.input, 'captured', {get: () => true})`;
  `__game.createRoom / joinRoom / roomAct / startRoom` (map: `roomAct({type: 'settings', patch: {map: 'steelyard'}})`); input lewat
  `input.down` / `input.rawMouse`; init script Playwright lewat `page.context().addInitScript` agar ikut ke popup. Modul (physics, bus) diambil dengan
  `import(url)` dari `performance.getEntriesByType('resource')` (URL ber-?t= setelah HMR).
- Catatan teknis penting: lihat "Keputusan implementasi". Bot juga mempertimbangkan granat saat INVESTIGATE
  (posisi terakhir target tak terlihat, 8–24 u) karena duel di layout ini umumnya selesai sebelum target "hilang" di ENGAGE.
- Catatan desain (nilai bot GDD tidak diubah): di map v1 bot Normal (sight 65) berduel antar-mezanin ±60 u → ±30–35 kill/menit;
  map v2 memotong garis pandang panjang → ±20 kill/menit, median jarak kill ±24 u (match TDM 50 kill ±2,5 menit).
  Menurunkan akurasi/jarak pandang bot tetap perlu persetujuan.
