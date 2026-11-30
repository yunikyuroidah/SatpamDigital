import urllib.request
import json
import base64

# 1. Test GET live.jpg
try:
    with urllib.request.urlopen('https://satpamdigital.id/capture/live.jpg', timeout=5) as r:
        data = r.read()
        print('live.jpg HTTP status:', r.status, 'Content-Length:', len(data))
except Exception as e:
    print('live.jpg GET error:', e)

# 2. Test POST push_live
try:
    dummy_img = b'\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x01\x00H\x00H\x00\x00\xff\xd9'
    payload = json.dumps({
        'is_live_stream_frame': True,
        'foto_base64': base64.b64encode(dummy_img).decode('utf-8')
    }).encode('utf-8')
    req = urllib.request.Request(
        'https://satpamdigital.id/api.php?action=push_live',
        data=payload,
        headers={'Content-Type': 'application/json', 'User-Agent': 'SatpamDigital-Live/1.0'},
        method='POST'
    )
    with urllib.request.urlopen(req, timeout=5) as r:
        resp = r.read().decode('utf-8')
        print('push_live HTTP status:', r.status, 'Response:', resp)
except Exception as e:
    print('push_live POST error:', e)
