import time
import shutil
import subprocess

print("==================================================================")
print("  DIAGNOSTIK & TEST AKTUATOR SATPAM DIGITAL (RASPBERRY PI)")
print("==================================================================")

PIN_BUZZER = 27  # Pin 13 Fisik (Active-HIGH: dl=Diam, dh=Bunyi)
PIN_LAMPU = 17   # Pin 11 Fisik (LED Active-HIGH: dl=Mati, dh=Nyala)

tool = "pinctrl" if shutil.which("pinctrl") else ("raspi-gpio" if shutil.which("raspi-gpio") else None)
print(f"Backend GPIO Terdeteksi: {tool or 'RPi.GPIO'}")

def set_pin(pin, high):
    lvl = "dh" if high else "dl"
    if tool:
        subprocess.run([tool, "set", str(pin), "op", lvl])
    else:
        import RPi.GPIO as GPIO
        GPIO.setwarnings(False)
        GPIO.setmode(GPIO.BCM)
        GPIO.setup(pin, GPIO.OUT)
        GPIO.output(pin, GPIO.HIGH if high else GPIO.LOW)

print("\n[1/3] STANDBY (3 detik): GPIO 27 = LOW (0V -> Buzzer DIAM), GPIO 17 = LOW (Lampu MATI)")
set_pin(PIN_BUZZER, False)
set_pin(PIN_LAMPU, False)
if tool == "pinctrl":
    subprocess.run(["pinctrl", "get", "27,17"])
time.sleep(3)

print("\n[2/3] ALARM ON (2 detik): GPIO 27 = HIGH (3.3V -> Buzzer BUNYI!), GPIO 17 = HIGH (Lampu NYALA!)")
set_pin(PIN_BUZZER, True)
set_pin(PIN_LAMPU, True)
if tool == "pinctrl":
    subprocess.run(["pinctrl", "get", "27,17"])
time.sleep(2)

print("\n[3/3] KEMBALI STANDBY: GPIO 27 = LOW (Buzzer DIAM), GPIO 17 = LOW (Lampu MATI)")
set_pin(PIN_BUZZER, False)
set_pin(PIN_LAMPU, False)
if tool == "pinctrl":
    subprocess.run(["pinctrl", "get", "27,17"])
print("==================================================================")
