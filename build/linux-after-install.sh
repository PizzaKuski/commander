
# Ubuntu blocks bubblewrap unless it has a profile. Claude's commands run inside bubblewrap, so allow it.
if [ "$(sysctl -n kernel.apparmor_restrict_unprivileged_userns 2>/dev/null)" = 1 ] && [ -d /etc/apparmor.d ] && ! ls /etc/apparmor.d/bwrap* >/dev/null 2>&1; then
  printf '%s\n' 'abi <abi/4.0>,' 'include <tunables/global>' 'profile bwrap /usr/bin/bwrap flags=(unconfined) {' '  userns,' '  include if exists <local/bwrap>' '}' > /etc/apparmor.d/bwrap
  apparmor_parser --replace /etc/apparmor.d/bwrap || true
fi
