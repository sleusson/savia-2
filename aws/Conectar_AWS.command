#!/bin/zsh
set -eu

savia_script_dir=${0:A:h}
python3 "$savia_script_dir/configure_lab.py" --clipboard
print ''
read -r '?Presiona Enter para terminar. El despliegue continuara desde el chat.'
