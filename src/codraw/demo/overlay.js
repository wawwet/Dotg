export const telemetry = document.querySelector("canvas#telemetry") ?? document.querySelector("#telemetry");
export const hudCanvas = document.createElement("canvas");
hudCanvas.width = 1280;
hudCanvas.height = 720;
export const hudContext = hudCanvas.getContext("2d");
hudContext.fillStyle = "#122b40";
hudContext.fillRect(0, 0, 210, 40);
hudContext.strokeStyle = "#43c9d7";
hudContext.strokeRect(1, 1, 208, 38);
hudContext.fillStyle = "#eec48d";
hudContext.font = "16px monospace";
hudContext.fillText("ORBITAL TELEMETRY", 12, 25);

const context = telemetry.getContext("2d");

export function drawTelemetry(frame, time) {
  context.clearRect(0, 0, 1280, 720);
  context.drawImage(hudCanvas, 24, 22);
  context.fillStyle = "#eec48d";
  context.font = "14px monospace";
  context.fillText("FRAME " + String(frame).padStart(4, "0"), 24, 80);
  context.fillText("T+" + time.toFixed(2) + "s", 24, 102);
  context.strokeStyle = "#43c9d7";
  context.strokeRect(24, 112, 200, 6);
  context.fillStyle = "#43c9d7";
  context.fillRect(24, 112, 200 * frame / 539, 6);
}

document.querySelector("#caption").textContent = window.CODRAW_PARAMETERS.caption;
