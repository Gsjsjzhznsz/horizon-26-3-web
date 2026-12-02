//! The wasm32 microphone backend: cpal's device stack has no wasm compile path, so the browser
//! build keeps the capture pool's machinery over a backend that lists no devices and refuses
//! every stream (`MicRefusal::NoDevice`), as a build without an input endpoint.

use super::*;

/// A capture backend with no devices: wasm32 has nothing to enumerate or open.
#[derive(Default)]
pub(super) struct NoMicBackend;

/// A device that never answers a probe: the backend lists none, so this is never built.
#[derive(Clone)]
pub(super) struct NoMicDevice;

impl BackendDevice for NoMicDevice {
    type InputConfigs = ();

    fn label(&self) -> Option<String> {
        None
    }

    fn stable_selector(&self) -> Option<String> {
        None
    }

    fn same_endpoint(&self, _other: &Self) -> bool {
        false
    }

    fn input_configs(&self) -> Result<Option<Self::InputConfigs>, mod_api::MicRefusal> {
        Ok(None)
    }
}

impl CaptureBackend for NoMicBackend {
    type Device = NoMicDevice;
    type Stream = ();

    fn devices(
        &self,
        _target: Option<&mod_api::MicTarget>,
        _listed_label_ids: &[String],
    ) -> Result<DeviceInventory<Self::Device>, mod_api::MicRefusal> {
        Ok(DeviceInventory {
            devices: Vec::new(),
            discovery_error: None,
        })
    }

    fn default_input_device(&self) -> Result<Option<Self::Device>, mod_api::MicRefusal> {
        Ok(None)
    }

    fn open_stream(
        &self,
        _device: &Self::Device,
        _probed: Option<()>,
        _spec: &mod_api::MicSpec,
        _ring: Arc<CaptureRing>,
        _events: Arc<StreamEvents>,
    ) -> Result<Self::Stream, mod_api::MicRefusal> {
        Err(mod_api::MicRefusal::NoDevice)
    }
}
