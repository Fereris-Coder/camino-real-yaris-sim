# Inicia el servidor local del simulador Camino Real (Toyota Yaris 2009)
$deps = "C:\Users\renat\camino-real-deps\node_modules"
Set-Location $PSScriptRoot
& "$deps\.bin\vite.cmd" --config "$PSScriptRoot\vite.config.mjs" --port 5173
