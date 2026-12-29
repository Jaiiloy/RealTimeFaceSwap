# Facet · Real-Time Face Swap Studio

> [!WARNING]
> **DO NOT USE FACET FOR ILLEGAL ACTIVITIES.**
>
> Never use Facet to commit fraud, impersonate someone to deceive others, harass people, create nonconsensual intimate content, or bypass identity checks. Get permission from anyone whose face you use and disclose the effect when sharing or streaming.

Turn a single portrait into a live face effect. Facet tracks one face in your camera feed, matches the photo to your lighting, and keeps your blinks and mouth movements visible. Save a picture, record a clip, or send the result to OBS and video calls.

[Windows setup](#windows-setup) · [Android setup](#android-setup) · [Using Facet](#using-facet) · [OBS and video calls](#obs-and-video-calls) · [Troubleshooting](#troubleshooting)

![Facet showing the same frame before and after face swapping. The camera input is on the left and the rendered output is on the right.](docs/images/comparison.jpg)

*Actual Facet output from a synthetic camera feed. The original is on the left. The right side uses a different synthetic portrait as the source face.*

| Choose your setup | What you can do |
| --- | --- |
| **Windows desktop** | Run offline after setup, compare both previews, capture PNG and WebM files, use OBS Browser Source or send video directly to OBS Virtual Camera. |
| **Android browser** | Open the HTTPS app, switch between front and rear cameras, compare previews, adjust the effect and save portrait or wide video. |
| **Hosted desktop browser** | Use the studio without installing Python. Open a clean output window for OBS Window Capture. |

> [!IMPORTANT]
> Use only your own photos or photos you have permission to use. Tell viewers when you're using a face effect. **If tracking fails or swapping is disabled, the output shows your original camera.** Check the preview before sharing or going live.

## Windows setup

You need **64-bit Python 3.13** with the Windows `py` launcher, Chrome or Edge with WebGL 2, and a webcam or DroidCam. [OBS Studio](https://obsproject.com/download) is optional for streaming and virtual camera output.

1. [Download the project ZIP](https://github.com/Jaiiloy/RealTimeFaceSwap/archive/refs/heads/main.zip) and extract it. Alternatively, clone the project with Git.
2. Run **`setup.bat`** once while online. It creates a project-local Python environment, installs the pinned Windows packages and verifies the bundled model files.
3. Run **`start.bat`**. Leave the terminal open. If the browser doesn't open, visit [http://127.0.0.1:8765](http://127.0.0.1:8765/).
4. When finished, end any recording, select **Stop camera**, then run **`stop.bat`** to close the server.

<details>
<summary>PowerShell installation with Git</summary>

```powershell
git clone https://github.com/Jaiiloy/RealTimeFaceSwap.git
Set-Location RealTimeFaceSwap
.\setup.bat
.\start.bat
```

To update an existing checkout, stop the server, run `git pull --ff-only`, repeat setup and restart. Refresh the browser with **Ctrl + F5**.

</details>

### Optional neural swap on Windows

1. After normal setup, run **`setup-neural.bat`** once. It installs ONNX Runtime with DirectML and downloads about 843 MB from the official InsightFace release. Facet verifies both files with SHA-256 at setup and on first use.
2. Restart Facet, choose **Swap controls → Swap engine → Neural**, add a permitted photo and start the camera. The first frame takes longer while the models load. **Auto-detect my glasses** looks for paired frame edges. **Keep my hair in front** uses the local hair model. Both are on by default in both engines. Disable either in Swap controls if it picks up unwanted details. Clear rims and side angles can be missed.
3. Start at 480p and 15 FPS. Choose **Fast · Mesh** for smoother motion if neural inference is slow. DirectML uses the default GPU when available. The camera processor setting controls landmark detection separately.

The browser sends aligned face crops and an identity vector to the local Python server on 127.0.0.1. Facet keeps them in memory. No cloud inference is required. Android and Vercel use the mesh engine only.

The [InsightFace model terms](https://github.com/deepinsight/insightface#license) restrict the pretrained models to non-commercial research unless separately licensed. Obtain permission for other uses, including public entertainment streams.

## Android setup

Use the hosted version in Chrome on Android. No APK or Python installation is needed on the phone.

1. If you already have a Facet deployment, open its **HTTPS URL** on your phone. Otherwise, [import the GitHub repository into Vercel](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FJaiiloy%2FRealTimeFaceSwap). Use the repository root, choose **Other** and keep the build overrides off. After deploying, open the resulting HTTPS link.
2. In **Faces**, confirm permission and tap **Add photo**. Pick a clear portrait from your gallery.
3. Tap **Start camera** and allow camera access. The hosted phone layout starts at **480 × 600**, **24 FPS**, with a preference for the front camera. The circular arrows switch cameras on supported phones.
4. Tap **Original** or **Face swap** to compare. Use **Adjust** for blending and head shape, **Color** for skin tone, or **Camera** for resolution, format and processing. Stop the camera before changing capture settings.
5. Tap **Screenshot** to save a PNG or **Record** to start a silent clip. Finish recording before switching cameras or leaving the page.

The Windows address `127.0.0.1` points to the device you're using. On your phone it points to the phone itself. Use HTTPS for [browser camera access](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia). The hosted app does not register a system-wide Android webcam.

| Phone studio | Saved portrait output |
| :---: | :---: |
| <img src="docs/images/phone.jpg" alt="Facet mobile interface showing the camera switch, previews, photo picker and touch controls" width="260"> | <img src="docs/images/portrait.png" alt="Portrait PNG saved by Facet without dashboard controls" width="330"> |

*Captured in Chrome with a phone-sized touch viewport. The portrait on the right is the PNG saved by the app. Device performance varies.*

## Using Facet

![Desktop studio with live previews, face library, swap controls, camera settings, skin tone and OBS output](docs/images/studio.jpg)

1. **Add a face.** Confirm permission, then choose **Add photo**, drop an image or paste it with **Ctrl + V**. Use a front-facing portrait with one face, even lighting and a relaxed expression. JPG, JPEG, PNG and WebP are supported up to 10 MB and 32 megapixels.
2. **Start the camera.** Select a video input, resolution and frame rate. If the device list is empty, allow camera access, stop capture, then choose the input. With DroidCam, connect your phone to its desktop client first.
3. **Check tracking.** The selected photo enables swapping automatically. Look for **TRACKING** above the result. Choose another thumbnail to switch faces without restarting. The library holds eight photos per tab.
4. **Tune the result.** Start with the default settings. If the jaw looks stretched, lower **Head shape**. If the outline is visible, increase **Edge softness**. Reduce **Face blend** to reveal more of your live features.
5. **Save or share.** Screenshot saves only the processed image. Record saves a silent WebM on supported browsers. Clips are buffered in memory and stop near 256 MB. Use OBS for audio or longer sessions.
6. **Clear your photos.** **Delete all** clears the library and cached face data. Reloading the tab also clears it. Files already saved to your device stay there.

| Control | Effect |
| --- | --- |
| Switch duration | A newly added or selected face fades in over 2.5 seconds while the camera is live. Choose 0 for an instant switch or up to 5 seconds for a slower transition. |
| Head shape | Starts at 100%. Adjusts the outline, eyes, nose and lips. During turns, the renderer uses estimated forehead, nose, lip, chin and jaw depth from the uploaded photo. A single front view cannot capture an exact side profile. At 0% your proportions stay unchanged. |
| Auto match | Samples both cheeks and uses a low-resolution copy of the live frame to match local skin color and shading while retaining portrait detail. Set it to 0% for manual control. |
| Brightness, warmth and tint | Adjust lightness and color casts. Use the jaw and neck as a reference. |
| Saturation, contrast and detail | Adjust color intensity, shadows and sharpening. Lower detail if textures look harsh. |

Head shape and skin tone settings follow the selected thumbnail. Facet uses landmark-based texture mapping. Extreme poses, glasses, fine hair and different expressions can still cause visible seams.

## OBS and video calls

### Use Facet as a Windows webcam

1. Install OBS Studio with its virtual camera driver. Keep OBS Studio's own virtual camera off.
2. In the Windows studio, choose **16:9 Wide**, select your physical camera or DroidCam, start capture and check the swapped preview.
3. Click **Start virtual camera**. Select **OBS Virtual Camera** in Google Meet under **Settings → Video → Camera**, or in the camera menu of Zoom, Teams or Discord. Select the microphone separately.
4. Keep the studio tab open. Click **Stop virtual camera** to stop sending video while keeping your preview running.

Only one sender can use the OBS driver at a time. Avoid selecting OBS Virtual Camera as Facet's own input.

### Use OBS scenes, recording or livestreaming

1. Leave Facet's virtual camera off. In OBS choose **Sources → + → Browser** and leave **Local file** off.
2. Use **Copy URL** in Facet or paste `http://127.0.0.1:8765/obs`. Match the source size and custom frame rate to Facet. The output stays blank until the studio is sending frames.
3. Add your microphone and check framing and audio sync. Use **Start Recording**, **Start Streaming**, or OBS's **Start Virtual Camera** to share the composed scene.
4. For the hosted desktop app, open **Output window** and use OBS **Window Capture → Studio Output** instead of the local URL.

| Resolution | 16:9 Wide | 4:5 Portrait |
| --- | --- | --- |
| 480p | 854 × 480 | 480 × 600 |
| 720p | 1280 × 720 | 720 × 900 |
| 1080p | 1920 × 1080 | 1080 × 1350 |

For **Facebook Live**, open [Live Producer](https://www.facebook.com/live/producer). Choose **Webcam** with OBS Virtual Camera for direct output, or **Streaming software** for OBS scenes. Keep stream keys private and check the audience and preview before going live.

## Troubleshooting

| Symptom | What to try |
| --- | --- |
| Black preview | Check the input name, camera permission, lens cover and DroidCam connection. Close competing camera apps and restart capture. |
| Low FPS or phone heating up | Try 480p, 15 or 24 FPS, 0% detail and 0% head shape. Close unused output windows. Compare CPU and GPU inference. Both use WebGL 2 for rendering. |
| Phone camera won't open | Use the HTTPS deployment in Chrome, allow camera permission, and try a different video input. Return to the tab and restart capture if Android paused it. |
| No virtual camera button | Use the Windows local server, select Wide and run setup after updating. The hosted build offers window capture. |
| Blank OBS source | Keep the studio open and running. Check the URL and refresh the OBS source. Use only one dashboard tab per local server. |
| Photo rejected | Try one well-lit face without heavy occlusion. Copy the image itself if pasting. |

## Contributors

- [Jaiiloy](https://github.com/Jaiiloy) — Project creator and maintainer.
- [ChatGPT](https://chatgpt.com/) by OpenAI — AI assistant for implementation, debugging, testing and documentation.

## Languages used

| Language | What it does in Facet |
| --- | --- |
| JavaScript | Handles camera capture, photo uploads, face tracking, recording and browser tests. |
| Python | Runs the local server, sends frames to OBS Virtual Camera and builds the hosted site. |
| HTML | Defines the dashboard and clean output page. |
| CSS | Styles the interface and adapts it to desktop and phone screens. |
| GLSL ES | Runs WebGL 2 shaders for face shape, skin tone and blending. |
| Windows Batch | Runs the setup, start and stop scripts on Windows. |

## How it works and privacy

[MediaPipe Face Landmarker](https://huggingface.co/litert-community/MediaPipe-FaceLandmarker) tracks the face in a browser worker. [Hair Segmenter](https://huggingface.co/litert-community/MediaPipe-ImageSegmenter-Hair) masks detected head hair once per photo. WebGL 2 renders the face mesh and blends the live eyes and mouth. The model files and MediaPipe runtime are verified by [prepare.py](prepare.py). See the [Apache 2.0 license](vendor/LICENSE).

The hosted build downloads the app and models, then processes photos and camera frames in your browser. Windows uses a loopback server for OBS and virtual camera output. Other programs on the same machine can access the local output URL. Keep the server private. Sending your video to a call or stream shares it with that service.

<details>
<summary>Build and test the project</summary>

[vercel.json](vercel.json) runs `python3 build.py` and publishes `dist`. To preview the static app locally, run the following commands from the repository root.

```powershell
python build.py
python -m http.server 8793 --bind 127.0.0.1 --directory dist
```

Open [the static preview](http://127.0.0.1:8793/). With Chrome, Node.js 22 and both local servers running, use a second terminal for the optional tests.

```powershell
npm ci --prefix tests --ignore-scripts
node tests/check.cjs
node tests/check.cjs --static
node tests/check.cjs --expressions
node tests/check.cjs --tone
node tests/mobile.cjs
```

These tests use a synthetic camera. The optional `node tests/virtual.cjs` sends a temporary test pattern to the installed Windows virtual camera. Close calls before running it.

To regenerate the README images, download the original **Man 2** JPEG linked below to `tests/source.jpg` and run `node tests/mobile.cjs --docs` with both servers running. The script uses that image as a test camera and saves the rendered results to `docs/images`.

</details>

**Screenshot credits** · The camera fixture uses [Man 2 by Owlsmcgee](https://commons.wikimedia.org/wiki/File:Man_2.jpg). The uploaded face uses [This Person Does Not Exist example by Lallint](https://commons.wikimedia.org/wiki/File:This_Person_Does_Not_Exist_example.jpg). Both portraits are synthetic and listed as public domain on Wikimedia Commons.
