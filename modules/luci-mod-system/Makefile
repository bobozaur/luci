#
# Copyright (C) 2008-2014 The LuCI Team <luci@lists.subsignal.org>
#
# This is free software, licensed under the Apache License, Version 2.0 .
#

include $(TOPDIR)/rules.mk

PKG_VERSION=$(PKG_SRC_VERSION)
PKG_RELEASE:=4

LUCI_TITLE:=LuCI Administration - Global System Settings
LUCI_DEPENDS:=+luci-base
LUCI_EXTRA_DEPENDS:=busybox (>=1.38.0-r4)

PKG_LICENSE:=Apache-2.0

include ../../luci.mk

# call BuildPackage - OpenWrt buildroot signature

