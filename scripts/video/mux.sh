#!/bin/bash
# mux.sh <metier> : webm -> mp4 1280x720 H.264, calé sur la musique (76,25 s)
set -e
t=$1; d=out-$t
v=$(python3 -c "import json;print(json.load(open('$d/marks.json'))['video'])")
end=$(python3 -c "import json;m=json.load(open('$d/marks.json'))['marks'];print(m[-1][1])")
M=${MUSIQUE:-/mnt/project-files/ouvrago-site/preuves/musique-demo.mp3}  # musique originale de la vidéo générale (PR #20)
mlen=76.2
f=$(python3 -c "print($mlen/$end)")
ffmpeg -v error -y -i "$v" -i "$M" -filter_complex "[0:v]trim=0:$end,setpts=(PTS-STARTPTS)*$f,fps=25,format=yuv420p,fade=t=in:st=0:d=0.4,fade=t=out:st=$(python3 -c "print($mlen-0.6)"):d=0.6[v];[1:a]atrim=0:$mlen,asetpts=PTS-STARTPTS[a]" -map "[v]" -map "[a]" -c:v libx264 -preset slow -crf 26 -profile:v high -movflags +faststart -c:a aac -b:a 96k -t $mlen final/ouvrago-$t.mp4
ffmpeg -v error -y -ss 2 -i final/ouvrago-$t.mp4 -frames:v 1 -q:v 4 final/ouvrago-$t-affiche.jpg
