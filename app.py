from flask import Flask, render_template, request, jsonify
from flask_mail import Mail, Message

app = Flask(__name__)

# Email Configuration (Use your email details here)
app.config["MAIL_SERVER"] = "smtp.gmail.com"  # Use Gmail SMTP
app.config["MAIL_PORT"] = 587  # SMTP Port for TLS
app.config["MAIL_USE_TLS"] = True
app.config["MAIL_USERNAME"] = "b02162326@gmail.com"  # Your Email
app.config["MAIL_PASSWORD"] = "woqh ujzg jfga lixk"  # Use App Password
app.config["MAIL_DEFAULT_SENDER"] = "b02162326@gmail.com"  # Sender Email

mail = Mail(app)

# Categorizing animals based on threat levels
low_threat = {"deer", "giraffe", "goat", "sheep", "horse", "cow"}
medium_threat = {"boar", "monkey", "wolf", "rhinoceros"}
high_threat = {"bear", "cheetah", "gorilla", "leopard", "lion", "tiger", "elephant"}


# --- ROUTES ---
@app.route("/")
def home():
    """Home page with project intro"""
    return render_template("home.html")


@app.route("/detect_page")
def detect_page():
    """Page that shows the live detection camera feed"""
    return render_template("index.html")


@app.route("/detect", methods=["POST"])
def detect():
    """API endpoint that receives detected animal and returns threat level"""
    data = request.get_json()
    detected_animal = data.get("animal", "").lower()  # Convert to lowercase

    # Determine threat level
    threat_level = "Unknown"
    if detected_animal in low_threat:
        threat_level = "Low"
    elif detected_animal in medium_threat:
        threat_level = "Medium"
    elif detected_animal in high_threat:
        threat_level = "High"

    # Send email if threat is Medium or High
    if threat_level in ["Medium", "High"]:
        send_alert_email(detected_animal, threat_level)

    return jsonify({"animal": detected_animal, "threat_level": threat_level})


# --- EMAIL ALERT FUNCTION ---
def send_alert_email(animal, threat_level):
    subject = f"⚠️ {threat_level} Threat Detected: {animal.capitalize()}"

    if threat_level == "Medium":
        message_body = (
            f"A {animal} has been detected near the farmland. Please be cautious."
        )
    elif threat_level == "High":
        message_body = f"🚨 URGENT ALERT! A {animal} has been detected near the farmland. Immediate action required! "
    else:
        message_body = f"A {animal} has been detected near the farmland."

    msg = Message(subject, recipients=["joblesstechiesg5@gmail.com"])
    msg.body = message_body
    mail.send(msg)


if __name__ == "__main__":
    app.run(debug=True)
