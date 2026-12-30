# Third-party components

| Component | Source and license |
| --- | --- |
| qrcode | [Project](https://github.com/lincolnloop/python-qrcode) and [included notice](vendor/LICENSE-qrcode) |
| typing_extensions | [Project](https://github.com/python/typing_extensions) and [included notice](vendor/LICENSE-typing_extensions) |
| pypdf 7.4.2 | [PyPI wheel](https://pypi.org/project/pypdf/7.4.2/#files) and [included license](licenses/LICENSE-pypdf) |

The Docker build uses the official Alpine Linux 3.22.8 base and signed Alpine 3.22 packages for Python, cryptography, PyJWT, certificate authorities and time zone data. See the [Alpine package index](https://pkgs.alpinelinux.org/packages?branch=v3.22&arch=aarch64) for licenses and source packages. Record the installed package revisions and review all license and source obligations before distributing a built image. No additional rights to Tiiny trademarks or artwork are granted.
