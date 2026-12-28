# Facet · Local Face Swap Studio

## Deploy on Vercel

[Import this repository into Vercel](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FJaiiloy%2FReal-Time-Face-Swap) or select it in **Add New → Project**. Use the repository root and the **Other** preset. Leave overrides off. [vercel.json](vercel.json) specifies `python3 build.py` and the `dist` output folder. No API keys, database or Python server are needed at runtime.

Open the HTTPS deployment in desktop Chrome or Edge, allow camera access, check consent, and paste a copied image with **Ctrl+V**. The browser downloads the app and model from the host. Camera frames and face photos stay in the browser. For OBS, click **Output window**, allow the popup and add **Window Capture → Studio Output** in OBS. Keep both windows open. The direct Browser Source URL and Windows GPU/RAM counters require the Windows installation below.

To test the static deployment locally, run `python build.py` then `python -m http.server 8793 --bind 127.0.0.1 --directory dist`. Open [the static preview](http://127.0.0.1:8793/). With the optional test driver installed, run `node tests/check.cjs --static` from a second terminal.

## Start on Windows

1. Open this folder. On this computer setup has already run. For a fresh installation, install Python 3.13 with the Windows Python launcher and Chrome or Edge. Double-click **setup.bat**. No administrator account, Node.js, CUDA or OBS plugin installation is required.
2. Double-click **start.bat**. Leave the server window open. Chrome or Edge opens [the studio](http://127.0.0.1:8765/). Use one studio tab. For a second view, use [OBS output](http://127.0.0.1:8765/obs).
3. Confirm you have permission. Drop a photo into the library or copy an image and press **Ctrl+V** anywhere on the dashboard. Facet selects the new face automatically. Copy the image itself, not its URL. Use one clear, centered face with even lighting, open eyes and a relaxed mouth. JPG/JPEG, PNG and WebP are supported up to 10 MB and 32 megapixels. The library holds eight faces in this tab.
4. Choose a camera, 720p and 30 FPS. Select **Start camera** and allow local camera access. The first start may show only Default camera. Stop and reopen the selector for device names after permission is granted.
5. Selecting a thumbnail enables swapping immediately. Adjust blend and sharpening while live. The square icon expands the output. Press Esc to return. Stop to change camera, processor, size or frame rate.
6. **Screenshot** downloads the output as PNG. **Record** saves a silent WebM when ended. Clips are buffered in memory and automatically finish at about 256 MB. End the recording before closing the tab. For audio or extended video use OBS.
7. **Stop** releases capture and live inference resources. **Delete all** clears source photos and landmarks from the gallery. Downloads remain on disk. Close the tab and run **stop.bat** to shut down the local service. Closing the tab alone leaves the server running.

**Privacy during live use** — Your real camera appears if swapping is off, the library is empty, or tracking fails. Facet adds no text to the video. Check the dashboard tracking status before broadcasting. Any text already in the camera feed remains visible. This is a creative effect for consenting users. Do not use it to misrepresent identity or bypass verification.

## Matching head shape

**Head shape** in Swap controls starts at 80%. The photo's forehead, cheek, jaw and chin proportions guide the visible outline. Use a front-facing portrait with a relaxed expression. Set the slider to 0% for your own outline or 100% for the strongest transfer. Each thumbnail keeps its own adjustment while the tab is open. The effect follows head tilt and fades on sharp turns.

This adjusts the visible front of the head. It cannot recover an unseen profile or replace the hairstyle. Nearby hair, glasses and background lines can bend with the outline. Reduce the slider if this is noticeable. Zero also skips the extra rendering pass.

## Matching the photo to your camera

The live camera supplies the eye openings, lash lines and mouth interior. Facet widens the blend around each eyelid independently during a blink and reveals more of your lips as your mouth opens. An unobstructed photo with relaxed lips and open eyes works best.

On import, Google's [MediaPipe Hair Segmenter](https://huggingface.co/litert-community/MediaPipe-ImageSegmenter-Hair) runs once on the photo. Its mask leaves the live image visible under detected hair, including bangs crossing the forehead. The library thumbnail still shows the original crop. Fine strands, beards and moustaches may remain. The model identifies head hair and cannot reconstruct skin hidden behind it. The [pinned model](https://storage.googleapis.com/mediapipe-models/image_segmenter/hair_segmenter/float32/1/hair_segmenter.tflite) is bundled under Apache 2.0 and checked by setup.

**Auto match** starts at 100%. Facet samples both cheeks several times a second and adjusts brightness, color, saturation, contrast and the lighting difference between the two sides of the face. Changes are smoothed to reduce flicker. The sliders fine-tune the automatic result. Set Auto match to 0% for manual correction alone. The original camera and background keep their colors.

- Compare the jaw with the neck. Adjust **Brightness** first, then increase **Edge softness** if there is a visible outline.
- Move **Warmth** left for cooler skin or right for warmer skin. Move **Tint** left for greener tones or right for more magenta.
- Reduce **Saturation** if the face looks too colorful. Lower **Contrast** for harsh shadows or increase it if the face looks flat.
- Each gallery photo remembers its own settings within this tab. **Reset** restores the selected photo's color controls. Obstructions and uneven light can affect matching, so use even lighting when possible.

## Use the right preview as a webcam (Windows)

1. Install OBS Studio with its virtual camera driver. Run **setup.bat** once after upgrading. Use the Windows studio at http://127.0.0.1:8765/ for this feature.
2. Choose your physical camera or DroidCam Video in Facet, start the camera, and check the right preview. Click **Start virtual camera** below it.
3. In Google Meet open **Settings → Video → Camera** and select **OBS Virtual Camera**. In Zoom or Teams choose the same camera. In OBS Studio add a **Video Capture Device** source and select **OBS Virtual Camera**. Select the microphone separately.
4. Keep Facet open and check your preview before joining. Apps using this camera can see the entire right output, including your real face when swapping is off or tracking fails. Click **Stop virtual camera** to stop sharing the output while keeping the preview running.

Facet sends video directly to the installed driver. OBS Studio can remain closed. Only one app can send to this driver at a time. If you want to add OBS overlays or scenes before a call, stop Facet's virtual camera and use the Browser Source workflow below instead. To avoid feedback, never use OBS Virtual Camera as Facet's input.

## OBS Studio

1. With Facet running, create a scene. Under **Sources**, choose **+ → Browser**. Leave **Local file** off.
2. Paste `http://127.0.0.1:8765/obs` using **Copy URL**. Leave Custom CSS empty. Match width and height to the selected output.

| Setting | Width | Height |
|---|---:|---:|
| 480p | 854 | 480 |
| 720p | 1280 | 720 |
| 1080p | 1920 | 1080 |

3. Enable **Use custom frame rate** and match the studio FPS. Match OBS Settings → Video as appropriate. Fit to screen with Ctrl+F. Do not add the same physical camera separately in OBS.
4. Start the studio camera. Allow a moment for **Output connected**. Keep the studio tab open and visible if possible. Check framing, FPS and mouth sync in a short recording. Add your microphone in OBS and adjust its sync offset in Advanced Audio Properties if needed.
5. Use **Start Recording** for a file or configure Settings → Stream and choose **Start Streaming** to broadcast. Streaming sends your program to your selected provider. Facet itself stays local.
6. For another app, select **Start Virtual Camera** in OBS, then choose **OBS Virtual Camera** in that app. Select your microphone separately. Stop Virtual Camera when finished. Avoid selecting it as Facet's input.

See the official [OBS Browser Source guide](https://obsproject.com/kb/browser-source) and [Virtual Camera guide](https://obsproject.com/kb/virtual-camera-guide).

## Facebook Live

Use one of these two routes. Before going live, check the audience, microphone and video preview. Tell viewers you're using a face effect. If tracking fails, the original camera image can appear on the broadcast.

### Camera only

1. Leave OBS Studio closed. In the Windows version of Facet, select your physical camera or DroidCam, enable the swap and click **Start virtual camera**. If the preview stutters, try 480p at 24 FPS with detail enhancement at 0%.
2. Open [Facebook Live Producer](https://www.facebook.com/live/producer) and choose **Webcam** if available. Select **OBS Virtual Camera** and your microphone separately.
3. Confirm the preview matches the right-hand panel in Facet before choosing **Go Live**. Keep Facet open. End the broadcast on Facebook before stopping the virtual camera.

### OBS scenes, gameplay or overlays

1. Leave both virtual camera buttons off. Follow the OBS Studio instructions above to add the Facet Browser Source and microphone to your scene.
2. Choose **Streaming software** in Facebook Live Producer. In OBS, select Facebook Live under **Settings → Stream** and enter the stream key from Live Producer. Keep the key private. If CPU use is high, try [Intel Quick Sync H.264](https://obsproject.com/kb/hardware-encoding) if available.
3. Click **Start Streaming** in OBS. Check the scene and audio in Live Producer, then choose **Go Live**. End the broadcast on Facebook and stop streaming in OBS when finished.

## How it works and what to expect

Google MediaPipe Face Landmarker detects one live face. Facet caches the source image and landmark coordinates in memory. A worker tracks moving features and a WebGL 2 shader maps the source texture triangle by triangle onto the live geometry. The mask softens the edges and lets the live eyes and mouth interior show through. Enhancement uses an unsharp mask. This is landmark-based texture transfer. It does not synthesize new views, hair, teeth or skin lighting. Large turns, occlusions, glasses, different skin tones or expressions can reveal stretching and seams. There is no identity embedding or recognition database.

Auto tries the MediaPipe GPU delegate and falls back to CPU if initialization or inference fails. CPU mode still uses WebGL 2 to draw the mesh. Windows and the browser choose the GPU. The test computer has Intel UHD and Arc A530M graphics, a Core i5-12450HX, about 16 GB RAM, Windows 11 and Python 3.13.5. Chrome selected UHD during testing. For more speed try 480p, 24 FPS, zero sharpening, CPU inference, or Windows Settings → System → Display → Graphics → Chrome/Edge → High performance, then restart the browser.

FPS measures processed frames per second. Latency averages local processing time through canvas submission, excluding capture, display, encoding and OBS. GPU shows the busiest Windows GPU engine across processes where available. RAM is system memory load. A dash means no measurement. Output settings request camera dimensions and FPS. Actual input can differ. Frames are center-cropped to fit. The OBS relay holds only the latest JPEG and encodes only while a viewer is polling.

## Local data and installation

The server binds to 127.0.0.1:8765. The browser loads all assets from this origin. Source files and landmarks stay in browser memory. Only output frames are relayed to the Python process on loopback for viewers. The URL has no password. Other local programs and users on this machine may view output while the studio runs. Do not expose or forward the port. No telemetry, cloud inference, firewall changes or background Windows service.

Windows setup installs pinned NumPy, Pillow and pyvirtualcam wheels from PyPI into the virtual environment for virtual camera output. Internet access is needed for initial installation. If the bundled files are absent, prepare.py fetches the pinned [MediaPipe Tasks Vision 0.10.32 package](https://www.npmjs.com/package/@mediapipe/tasks-vision/v/0.10.32) and Google's [Face Landmarker float16 v1 bundle](https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task). Setup verifies SHA-256 before extraction. See [Google's guide](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker/web_js), the [model card](https://huggingface.co/litert-community/MediaPipe-FaceLandmarker) and vendor/LICENSE for Apache 2.0 terms. Respect rights in any source photos.

## Troubleshooting and tests

- After updating an older installation, restart the server and reload the dashboard, then re-add your photos to apply the new hair mask.
- With the test driver installed, run `node tests/check.cjs --expressions` to check hair transparency and cheek coverage on a synthetic photo and simulate blink and speech landmark changes.

- If startup fails, rerun setup.bat. A port conflict requires closing the other instance or freeing port 8765. Never turn off security software.
- For a missing camera, check Windows Settings → Privacy & security → Camera, browser site permissions and the hardware shutter. Close other camera programs. Reconnect the device and restart capture.
- For blank OBS, open the output link in Chrome, check the camera is running and refresh the Browser Source. After a server restart reload the studio tab. Keep the browser awake. A black page while stopped is expected.
- If WebGL fails, enable browser graphics acceleration and restart the browser. Use the latest installed Intel graphics driver. Try CPU for inference failures.
- Optional development test with Node 22, Chrome and the studio running: `npm ci --prefix tests --ignore-scripts` if the test driver is absent, then `node tests/check.cjs`. The test uses a [public-domain synthetic portrait](https://commons.wikimedia.org/wiki/File:This_Person_Does_Not_Exist_example.jpg), a color variant for pixel checks and an injected moving canvas track. It never opens the real camera. Tests cover validation, texture changes, CPU/GPU paths, forced fallback, local output dimensions, disconnect, track cleanup and downloads. They do not certify physical camera performance, speech/blink quality, OBS capture or long-session memory usage.
