"""Private app state. Refuse legacy stores and never repair permissions in place."""
import contextlib
import fcntl
import os
from pathlib import Path
import stat
import tempfile

def folder():
    root=Path(os.environ.get("TIINY_DATA_DIR", "/data"))
    if not root.is_absolute() or root.is_symlink() or not root.is_dir():
        raise ValueError("A dedicated data directory is required.")
    path=root/"tiiny-go-web"
    path.mkdir(mode=0o700,exist_ok=True)
    st=path.lstat()
    if not stat.S_ISDIR(st.st_mode) or st.st_uid!=os.getuid() or st.st_mode & 0o077:
        raise ValueError("The private application directory must be owner-only.")
    return path


@contextlib.contextmanager
def exclusive(path, wait=True):
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_NOFOLLOW|os.O_NONBLOCK,0o600)
    try:
        st=os.fstat(fd)
        if not stat.S_ISREG(st.st_mode) or st.st_uid!=os.getuid() or st.st_nlink!=1 or st.st_mode & 0o077:
            raise ValueError("Invalid lock file.")
        fcntl.flock(fd,fcntl.LOCK_EX | (0 if wait else fcntl.LOCK_NB))
        yield
    finally:
        os.close(fd)


def _read(path):
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as f:
        s = os.fstat(f.fileno())
        if (not stat.S_ISREG(s.st_mode) or s.st_uid != os.getuid() or s.st_nlink != 1
                or s.st_mode & 0o077 or s.st_size > 16384):
            raise ValueError("unsafe pairing file")
        return f.read(16385)


def _commit(path, data):
    """Keep one atomic snapshot. Neither a raw cookie nor a pairing URL is written."""
    if data is None:
        path.unlink(missing_ok=True)
    else:
        with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
            try:
                tmp.write(data)
                tmp.flush()
                os.fsync(tmp.fileno())
                os.replace(tmp.name, path)
            finally:
                Path(tmp.name).unlink(missing_ok=True)
    directory = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(directory)
    finally:
        os.close(directory)
