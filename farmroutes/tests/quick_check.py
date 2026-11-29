import urllib.request
r = urllib.request.urlopen("http://localhost:5000")
print("Status:", r.status)
html = r.read().decode()
print("Logo tag:", "logo.jpg" in html)
sections = ["hero","problem","mathematics","solution","demo","results","roadmap","impact","data","downloads"]
print("All sections:", all(f'id="{s}"' in html for s in sections))
