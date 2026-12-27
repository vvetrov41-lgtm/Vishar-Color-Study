# Color Lab — first Apple release preparation (draft)
Source baseline: canonical main `683d6a1d328e807cadf6935bab47dbc0fdba3d5b`, 27 December 2026. This is a source-only release packet, not an App Store submission, signed build or public privacy policy. Do not merge or publish without the normal review and owner's release decision.

## What already exists

- Existing Capacitor iOS application in `engine/ios/App`; bundle identifier `com.vishartattoo.colorstudy`; device display name Color Lab; iPhone and iPad; iOS 16.0 minimum.
- Xcode settings MARKETING_VERSION 1.0, CURRENT_PROJECT_VERSION 1, automatic signing (no developer team committed). Preserve bundle ID. Choose first real distribution build number after checking the actual App Store Connect history. Increment it for subsequent uploads.
- Icon catalogue with 1024px universal, dark and tinted entries; inspect real compiled icon assets rather than assuming acceptance.
- Ten native language declarations (English, Russian, Spanish, Turkish, German, Brazilian Portuguese, Korean, Japanese, French, Italian) and localized camera/photo permission strings. English (UK) listing first; listing translations can follow; do not claim a Chinese translation.
- Native-only Vite build (`engine/package.json`: `npm run build:ios`) bundles the local application, removes large diagnostics samples, service worker and hosting headers, and synchronizes Capacitor. The iOS mode hides diagnostics and original-app reference presets. Existing `npm run test:ios-hooks` verifies no debug hooks.
- `PrivacyInfo.xcprivacy` declares no tracking or collected data, and file timestamp reason C617.1 for filesystem access; Xcode includes it in Resources. Confirm all final bundled SDK manifests and actual data flow before attesting to privacy.
- Current canonical adds Photo picked-colour matching and the paint line/code correction (#29/#30) beyond #28. Earlier unsigned GBox tests are evidence only for the earlier exact revision. They do not constitute a signed TestFlight archive or physical-device verification of this revision.

## App Store Connect text (proposed English UK listing)

Name (subject to availability and owner approval): **Vishar Color Lab**. Device display name remains Color Lab.
Subtitle: **Colour, tone & tattoo tools**
Primary category proposal: Graphics & Design (confirm available App Store category in account).
Keywords proposal: `colour,palette,painting,tattoo,stencil,tone,value,notan,pigment,print,photo,grid`
Promotional text: **Study light, tone and colour from a reference photo, prepare a stencil or print at a chosen physical size.**

Description:

Color Lab is a practical reference-image workspace for artists, painters and tattoo artists.

Open a photo, crop and adjust it, then study tonal values, colour temperature and the palette. Use the eyedropper to inspect an individual colour or highlight related areas in the image. Compare nearby shades from paint and tattoo-ink catalogues.

Simplify a reference into larger colour or value shapes, prepare linework, add a grid and lay out print sheets at a selected physical size. Export images and PDF print layouts, including A4 and US Legal. Save a project and return to it later.

Image processing is designed to run on your device, without an account or an image-upload service. Import photos and share results using the system's own controls.

Catalogue colours and mixing suggestions are screen-based approximations, not measurements of actual paint, verified tattoo-ink recipes or promises about healed tattoo results. Always consult the manufacturer's information and test materials appropriately. The app is an artistic planning tool, not medical advice.

Beta description: Study reference images, inspect tones and colours, prepare linework and printable layouts on iPhone/iPad.
Beta feedback notes: Test importing a new photo, pinch and scrolling, one picked colour, export, actual print sizing and reopening a saved project. Report device/OS, steps and expected vs actual behaviour. Use your own synthetic or appropriately authorised image; do not attach client photos.
App Review notes: No account or login required. Start with an authorised local reference image or an authorised included sample, open Photo, use the pipette, then try Study, Colour, Tattoo and Print. Native sharing/export is initiated by the user. Explain any catalogue limitations in situ. Do not provide fictitious credentials.

## Privacy policy copy (draft; publish only after verification)

**Color Lab privacy policy**

Color Lab is a local, image-analysis and artistic planning application. It processes the reference images you choose using your device. The application is designed without an account system, advertising tracker or first-party image-upload service.

When you select a photo, its working copy and edits may be retained locally in the application so you can resume your work. Saved projects are stored locally in the app's project database. On iOS, saved projects may also be mirrored as `.vishar` documents in the application's Files/Projects folder. App preferences are stored on the device. The app can use the camera only when you choose to take a reference photo and can save an image or export a file at your request.

Sharing through the system share sheet, saving to Photos or Files, and opening an external link are user-initiated actions. The destination application or service is governed by its own privacy policy and permissions. Device backups and storage locations selected by the user can also be governed by Apple's or the chosen storage provider's settings. Color Lab does not control those services.

You can remove a project within the app and clear its draft. Copies in the Files/Projects folder, exports, shared files, and copies saved elsewhere may remain until you remove them in the corresponding location. You can withdraw camera/photo permissions in iOS Settings. Uninstalling removes the app's local container, but not necessarily exports, backups or files saved outside it. Only send a test image to support if you have permission to share it.

If you contact support, the information you choose to provide will be used to respond to the request. The developer's verified public support address, identity, support-message retention/deletion contact and effective date must be completed and approved before publication. Do not publish placeholders or assert that support data is never received.

**Verification gate:** this wording reflects the current source paths `engine/dev/projects.ts`, `engine/dev/native.ts` and `engine/dev/App.svelte`. In-app deletion does not automatically remove the independent Files mirror; do not claim complete deletion without addressing both. Confirm exact release behaviour and any SDK/OS-initiated network requests on the final build. Data Not Collected is a proposed App Privacy answer, not a submitted declaration.

## Support page copy (draft)

**Color Lab support**

Need help with importing a photo, analysing a colour, printing at scale or recovering a saved project? Contact [verified public developer support address to be supplied]. Include your iPhone/iPad model, iOS version, app version, what you were trying to do, and what happened. Please do not include client images, private conversations or personal data; a synthetic example is usually enough. For print sizes, use 100% scaling and check the printed ruler. Saved project copies may also be available in Files.

Final URLs: use the existing canonical Color Study Pages project to host stable /privacy.html and /support.html only after the owner approves the contact and publication. Add one easily accessible native Help/About privacy link (not a redesign), using the approved public privacy URL and/or a local policy copy. Verify both public URLs are direct HTTPS 200, readable and accurate. Do not change existing unrelated website layouts, analytics or external infrastructure. Support contact, developer legal identity, pricing, availability and App Store name require actual owner decisions; no guessed addresses or personal information.

## Release asset / rights gate

- Verify authorisation to redistribute the four built-in fixture images (`engine/test/fixtures/{stilllife,landscape,flash,portrait}_1k.png`) and `engine/public/start-sample.webp` and icons; the build includes these examples despite removing large synthetic benchmark samples. Their redistribution rights were not established by this repository audit. If rights cannot be confirmed, use clearly owned/licensed or synthetic replacements and document provenance before public distribution.
- Verify catalogue provenance, permitted redistribution and any attribution for `engine/public/art-paints.json`, `engine/src/core/inks.json` (catalogues originate from project research including retailer swatch photos). Manufacturer names should identify reference products, not imply affiliation. Review included dependency licence/notice obligations. Do not claim ownership of third-party brands, imagery, data or original application.
- Use synthetic or appropriately authorised images for all store screenshots. No client photos or fake device screenshots. Show actual app features; no promised physical pigment accuracy, prices, competitor endorsement, or unavailable features.
- Screenshot plan: capture a coherent set of 5 actual screens on the required iPhone and iPad simulator models: (1) Photo and colour card, (2) tonal study, (3) picked-colour paint catalogue, (4) drawing/stencil tools, (5) print layout. Confirm current required large iPhone and 13-inch iPad dimensions in Apple's screenshot specification; use original simulator PNGs, avoid artificial device decoration. Additional locale screenshots only where useful.
- Confirm accurate age-rating questionnaire, Content Rights, export compliance (current plist ITSAppUsesNonExemptEncryption=false; verify final binary and actual encryption use before attesting), privacy labels and applicable regional developer disclosures. No guesses or automatic legal declarations.

## Exact pre-membership native acceptance (local, no paid CI)

When the Mac is free, use a new isolated exact clean source checkout, not the owner's working tree. Verify canonical main remains the audited revision or deliberately update the source baseline. Use the already established Node 24 and Xcode 27.3 environment; sequential builds, at most two build jobs, no new credentials, no App Store upload. Existing GitHub iOS simulator workflow is manually triggered and requires runner xcode-27; do not dispatch or spend exhausted hosted quota. Its historical simulator screenshot stage was not fully accepted.

1. Check the exact source, lockfile and dependencies; reuse verified existing dependency cache where possible. Run the existing iOS hooks/regression once if not already proven on exact source, then `npm run build:ios` in engine.
2. Build one unsigned device archive/candidate using the existing App scheme and iphoneos arm64, CODE_SIGNING_ALLOWED=NO and -jobs 2, record source SHA/SDK/minimum OS/CFBundleIdentifier/version/build/assets/compiled privacy manifest. ZIP/device IPA if separately needed for GBox (not an Apple-uploadable archive). Do not imply signing, provisioning or Apple acceptance.
3. Separately one unsigned iOS simulator build (`xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -derivedDataPath [isolated-path] -jobs 2 CODE_SIGNING_ALLOWED=NO build`). Boot no more than one device at a time; capture iPhone/iPad screenshots with actual authorised reference, then shut it down. Verify iOS mode has no diagnostics/debug hooks, no accidental remote server URL, no raw test data, and correct catalogue/assets.
4. Targeted practical native flow: launch → first language choice → import synthetic image → picked colour → export/print sheet → saved project/reload → permission refusal without crash → offline mode. Verify real iPhone/iPad using owner's GBox/physical device when available; simulator cannot establish physical pinch, camera, AirPrint or VoiceOver acceptance. Verify Share Sheet and actual printed size separately when appropriate. No broad test reruns for unrelated design.
5. Final archive screen/metadata and rights/privacy gate; freeze exact candidate. Preserve prior unsigned artifact. No production or paid service.

## After the owner personally enrolls

Confirm Apple Developer Program membership in the owner's account and app name/bundle ID availability. Set up actual signing team and profiles through Xcode's normal protected workflow (never request or export Apple password/private signing key). Archive the exact accepted revision for distribution, validate and upload to App Store Connect only after explicit owner authorization. Use a normal App Store Connect distribution archive, not a TestFlight Internal Only archive if the same build may later be shared externally or submitted to App Review. Set actual unique build number. First internal TestFlight; external testers require Apple's initial beta review; then final App Review and separate manual release decision. Apple's processing/review times are not guaranteed. None of these steps is completed by an unsigned IPA.

Official references checked 27 December 2026:
- [Distribution and membership](https://developer.apple.com/documentation/xcode/distributing-your-app-for-beta-testing-and-releases/)
- [TestFlight overview](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/)
- [Upload builds](https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds)
- [Screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications)
- [Platform version information](https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information/)
- [Manage app privacy](https://developer.apple.com/help/app-store-connect/manage-app-information/manage-app-privacy/)
- [App Review guidelines, privacy and rights](https://developer.apple.com/app-store/review/guidelines/)
