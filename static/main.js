/* jshint esversion:6 */

$(function () {
    const { InferenceEngine, CVImage } = inferencejs;
    const inferEngine = new InferenceEngine();

    const video = $("video")[0];

    var workerId;
    var cameraMode = "environment"; // or "user"
    let stream = null; // To hold the media stream
    let isCameraOn = true;
    
    // --- STATE VARIABLES ---
    let isBuzzerMuted = false;
    let isRecording = false;
    let threatSensitivity = 5; // Default: 5 (from slider)
    let frameCount = 0;
    let lastTime = performance.now();
    
    // --- SCALING VARIABLES FOR RENDERING ---
    let scaleX = 1;
    let scaleY = 1;

    // Initial log entry
    updateThreatHistory("System", "SAFE", "System started.", true); // Added 'true' to force log for startup

    // --- Core Functions for Camera/Model Setup (resizeCanvas and videoDimensions are included) ---

    const startVideoStreamPromise = function(facingMode = cameraMode) {
        if (stream) {
             stream.getTracks().forEach(track => track.stop());
        }
        cameraMode = facingMode; // Update global mode
        return navigator.mediaDevices
            .getUserMedia({
                audio: false,
                video: { facingMode: cameraMode }
            })
            .then(function (mediaStream) {
                stream = mediaStream; 
                return new Promise(function (resolve) {
                    video.srcObject = stream;
                    video.onloadeddata = function () {
                        video.play();
                        resizeCanvas(); // Recalculate dimensions on data load
                        resolve();
                    };
                });
            })
            .catch(function(e) {
                console.error("Error accessing media devices.", e);
                alert("Could not start camera. Please check permissions or switch feed.");
                isCameraOn = false;
                $("#camera-toggle-btn").text("▶️ Turn Camera On");
            });
    };

    const loadModelPromise = new Promise(function (resolve, reject) {
        updateSystemHealth("Model Status: Loading...", "warning");
        inferEngine
            .startWorker("final_animal", "13", "rf_xY0aVvtSlOYZrjh6NO9Uw252TmR2")
            .then(function (id) {
                workerId = id;
                updateSystemHealth("Model Status: Loaded", "ok");
                resolve();
            })
            .catch((e) => {
                updateSystemHealth("Model Load Failed", "critical");
                reject(e);
            });
    });

    // Start everything on load
    Promise.all([startVideoStreamPromise(), loadModelPromise]).then(function () {
        $("body").removeClass("loading");
        detectFrame();
    });

    // --- UI/Canvas Setup ---

    var canvas, ctx;
    const font = "16px sans-serif";

    function getVideoDisplayDimensions(video) {
        const videoRatio = video.videoWidth / video.videoHeight;
        const containerWidth = video.offsetWidth;
        const containerHeight = video.offsetHeight;
        const containerRatio = containerWidth / containerHeight;
        
        let width, height;

        if (containerRatio > videoRatio) {
            height = containerHeight;
            width = containerHeight * videoRatio;
        } else {
            width = containerWidth;
            height = containerWidth / videoRatio;
        }

        return { 
            width: width, 
            height: height,
            left: (containerWidth - width) / 2 + video.offsetLeft,
            top: (containerHeight - height) / 2 + video.offsetTop
        };
    }

    $(window).resize(function () {
        resizeCanvas();
    });

    const resizeCanvas = function () {
        $("canvas").remove();
        canvas = $("<canvas/>");
        ctx = canvas[0].getContext("2d");

        canvas[0].width = video.videoWidth;
        canvas[0].height = video.videoHeight;

        const displayDims = getVideoDisplayDimensions(video);
        
        canvas.css({
            width: displayDims.width,
            height: displayDims.height,
            position: 'absolute',
            top: displayDims.top, 
            left: displayDims.left 
        });
        
        $("#camera-block").append(canvas);

        scaleX = video.videoWidth / 320; 
        scaleY = video.videoHeight / 240;
    };
    
    const renderPredictions = function (predictions) {
        ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);

        const animalCount = predictions.length;
        $("#animal-count").text("Total Animals: " + animalCount);

        predictions.forEach(function (prediction) {
            const { x, y, width, height } = prediction.bbox;

            const drawX = (x - width / 2) * scaleX;
            const drawY = (y - height / 2) * scaleY;
            const drawW = width * scaleX;
            const drawH = height * scaleY;

            // Draw bounding box
            ctx.strokeStyle = prediction.color;
            ctx.lineWidth = 4;
            ctx.strokeRect(drawX, drawY, drawW, drawH);

            // Draw label background
            ctx.fillStyle = prediction.color;
            ctx.font = font; 
            const textWidth = ctx.measureText(prediction.class).width;
            const textHeight = parseInt(font, 10);
            
            ctx.fillRect(drawX, drawY, textWidth + 8, textHeight + 4);
        });

        predictions.forEach(function (prediction) {
            const { x, y, width, height } = prediction.bbox;
            
            const drawX = (x - width / 2) * scaleX;
            const drawY = (y - height / 2) * scaleY;

            // Draw the text on top
            ctx.font = font;
            ctx.textBaseline = "top";
            ctx.fillStyle = "#000000";
            ctx.fillText(
                prediction.class,
                drawX + 4,
                drawY + 1
            );
        });

        if (predictions.length > 0) {
            const detectedAnimal = predictions[0].class; 
            $("#detection-label").text("Detected: " + detectedAnimal);
            sendDetectionToServer(detectedAnimal);
        } else {
            $("#detection-label").text("No Animal Detected");
            updateBuzzerStatus("SAFE"); 
        }
    };

    const detectFrame = function () {
        if (!workerId || !isCameraOn) {
            return requestAnimationFrame(detectFrame);
        }
        
        if (frameCount++ % 3 !== 0) {
            return requestAnimationFrame(detectFrame);
        }

        const currentTime = performance.now();
        const elapsed = currentTime - lastTime;
        
        if (elapsed > 1000) { 
            const fps = (frameCount / (elapsed / 1000)).toFixed(1);
            $("#fps-counter").text("FPS: " + fps);
            frameCount = 0;
            lastTime = currentTime;
        }

        const image = new CVImage(video, { width: 320, height: 240 });

        inferEngine
            .infer(workerId, image)
            .then(function (predictions) {
                requestAnimationFrame(detectFrame);
                renderPredictions(predictions);
            })
            .catch(function (e) {
                console.log("CAUGHT", e);
                updateSystemHealth("Inference Error", "warning");
                requestAnimationFrame(detectFrame);
            });
    };


    // --- SERVER COMMUNICATION & STATUS UPDATES ---

    function updateBuzzerStatus(threatLevel) {
        const $status = $("#buzzer-status");
        const $alertBox = $("#alert-box"); // Reference to the alert box
        $status.removeClass("status-safe status-medium status-high");
        let statusText = "Buzzer Status: ";
        
        if ((threatLevel === "HIGH" || threatLevel === "MEDIUM") && !isBuzzerMuted) {
            
            // LOGIC CHANGE 1: Buzzer Window (Alert Box) shows for HIGH/MEDIUM
            $alertBox.fadeIn(200); 

            if (threatLevel === "HIGH") {
                $status.addClass("status-high");
                statusText += "ON (High Threat)";
            } else { // MEDIUM
                $status.addClass("status-medium");
                statusText += "ON (Medium Threat)";
            }
        } else {
            // LOGIC CHANGE 1: Buzzer Window (Alert Box) hides for SAFE/Muted
            $alertBox.fadeOut(200); 

            $status.addClass("status-safe");
            statusText += (isBuzzerMuted ? "MUTED / " : "") + "Safe/OFF";
        }
        $status.text(statusText);
    }
    
    function updateSystemHealth(message, level) {
        const $health = $("#system-health");
        $health.removeClass("health-ok health-warning health-critical");
        $health.text(`System Health: ${message}`);
        
        if (level === "ok") $health.addClass("health-ok");
        else if (level === "warning") $health.addClass("health-warning");
        else if (level === "critical") $health.addClass("health-critical");
    }

    // LOGIC CHANGE 2: Added optional parameter to force logging (for startup message)
    function updateThreatHistory(animal, threatLevel, detail = "", forceLog = false) { 
        
        // LOGIC CHANGE 2: Skip logging if the threat is SAFE and not explicitly forced
        if (threatLevel === "SAFE" && !forceLog) {
            return;
        }
        
        const timestamp = new Date().toLocaleTimeString();
        const $list = $("#threat-history-list");
        
        let listItemClass = "threat-safe";
        if (threatLevel === "HIGH") {
            listItemClass = "threat-high";
        } else if (threatLevel === "MEDIUM") {
            listItemClass = "threat-medium";
        }
        
        const detailText = detail ? ` (${detail})` : '';
        // LOGIC CHANGE 2: Removed "Threat: ${threatLevel}" from the text if it's SAFE (startup message)
        const threatDisplay = threatLevel === "SAFE" ? "" : ` - Threat: ${threatLevel}`;
        
        const newItem = $(`<li class="${listItemClass}">[${timestamp}] ${animal}${threatDisplay}${detailText}</li>`);
        
        $list.prepend(newItem);

        while ($list.children().length > 10) {
            $list.children().last().remove();
        }
    }

    let lastSent = 0;
    function sendDetectionToServer(detectedAnimal) {
        const now = Date.now();
        if (now - lastSent < 2000) return;
        lastSent = now;
        
        fetch("/detect", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ animal: detectedAnimal, sensitivity: threatSensitivity }),
        })
            .then((res) => {
                updateSystemHealth("Server Ping: OK", "ok");
                return res.json();
            })
            .then((data) => {
                let mockThreat = "SAFE";
                
                // --- FIX: Robust Mock Logic for Threat Classification ---
                if (data.animal.includes("Human") || data.animal.includes("Bear")) {
                    mockThreat = threatSensitivity >= 3 ? "HIGH" : "MEDIUM";
                } else if (data.animal.includes("Deer") || data.animal.includes("Boar")) {
                    mockThreat = threatSensitivity >= 6 ? "HIGH" : (threatSensitivity >= 4 ? "MEDIUM" : "SAFE");
                } else {
                    mockThreat = threatSensitivity >= 8 ? "MEDIUM" : "SAFE"; // Small animals
                }
                
                updateBuzzerStatus(mockThreat);
                // LOGIC CHANGE 2: Will now only log MEDIUM/HIGH events (handled inside the function)
                updateThreatHistory(data.animal, mockThreat); 
            })
            .catch((err) => {
                console.error("Server Error:", err);
                updateSystemHealth("Server Error", "critical");
                updateBuzzerStatus("SAFE");
            });
    }

    // --- CONTROL FUNCTIONS (toggleCamera, captureFrame, etc. remain the same) ---

    window.adjustThreatLevel = function(value) {
        threatSensitivity = parseInt(value, 10);
        let status = "Low";
        if (threatSensitivity > 3) status = "Medium";
        if (threatSensitivity > 7) status = "High";
        
        $("#sensitivity-value").text(`${status} (${threatSensitivity})`);
    };

    window.switchVideoFeed = function(feedId) {
        const newMode = (feedId === 'feed1') ? 'environment' : 'user';
        
        startVideoStreamPromise(newMode).then(() => {
            isCameraOn = true;
            $("#camera-toggle-btn").text("🎥 Turn Camera Off");
            $("#detection-label").text(`Feed ${feedId} Active. Detecting...`);
            resizeCanvas();
        });
    };
    
    window.toggleBuzzerMute = function() {
        isBuzzerMuted = !isBuzzerMuted;
        if (isBuzzerMuted) {
            $("#buzzer-mute-btn").html("🔊 Unmute Buzzer");
        } else {
            $("#buzzer-mute-btn").html("🔇 Mute Buzzer");
        }
        // Force status update to reflect mute/unmute change immediately
        updateBuzzerStatus($("#buzzer-status").hasClass("status-high") ? "HIGH" : $("#buzzer-status").hasClass("status-medium") ? "MEDIUM" : "SAFE");
    };

    window.toggleRecording = function() {
        isRecording = !isRecording;
        const $btn = $("#record-btn");
        
        if (isRecording) {
            $btn.addClass("is-recording");
            $btn.html("⏹️ Stop Recording");
            console.log("Pinging server to start recording...");
        } else {
            $btn.removeClass("is-recording");
            $btn.html("⏺️ Start Recording");
            console.log("Pinging server to stop recording...");
        }
    };
    
    window.toggleCamera = function() {
        if (isCameraOn) {
            if (stream) {
                stream.getTracks().forEach(track => track.stop());
            }
            isCameraOn = false;
            video.srcObject = null;
            ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
            $("#camera-toggle-btn").text("▶️ Turn Camera On");
            $("#detection-label").text("Camera Off");
            $("#animal-count").text("Total Animals: 0");
            $("#fps-counter").text("FPS: 0");
            updateBuzzerStatus("SAFE");
        } else {
            startVideoStreamPromise().then(() => {
                isCameraOn = true;
                $("#camera-toggle-btn").text("🎥 Turn Camera Off");
                $("#detection-label").text("Detecting...");
            });
        }
    };

    window.captureFrame = function() {
        if (!isCameraOn) {
            alert("Camera must be on to capture a frame.");
            return;
        }

        const tempCanvas = document.createElement('canvas');
        tempCanvas.width = video.videoWidth;
        tempCanvas.height = video.videoHeight;
        const tempCtx = tempCanvas.getContext('2d');
        
        tempCtx.drawImage(video, 0, 0, tempCanvas.width, tempCanvas.height);
        tempCtx.drawImage(canvas[0], 0, 0, tempCanvas.width, tempCanvas.height);

        const imageURL = tempCanvas.toDataURL("image/png");

        const link = document.createElement('a');
        link.href = imageURL;
        link.download = 'wildlife_detection_' + new Date().getTime() + '.png';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };
});