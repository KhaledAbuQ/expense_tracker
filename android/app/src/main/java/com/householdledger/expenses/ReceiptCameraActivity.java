package com.householdledger.expenses;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.util.Size;
import android.view.MotionEvent;
import android.view.Surface;
import android.view.View;
import android.widget.Button;
import android.widget.TextView;

import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.camera.core.Camera;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.FocusMeteringAction;
import androidx.camera.core.ImageCapture;
import androidx.camera.core.ImageCaptureException;
import androidx.camera.core.Preview;
import androidx.camera.core.TorchState;
import androidx.camera.core.resolutionselector.ResolutionSelector;
import androidx.camera.core.resolutionselector.ResolutionStrategy;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.camera.view.PreviewView;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;

import java.io.File;
import java.io.IOException;
import java.util.concurrent.TimeUnit;

public class ReceiptCameraActivity extends AppCompatActivity {
    static final String PHOTO = "receiptPhoto";
    static final String ERROR = "receiptCameraError";
    private PreviewView viewfinder;
    private Button shutter;
    private Button light;
    private TextView message;
    private Camera camera;
    private ImageCapture capture;
    private File inProgress;
    private final androidx.activity.result.ActivityResultLauncher<String> cameraPermission =
            registerForActivityResult(new ActivityResultContracts.RequestPermission(), granted -> {
                if (granted) openCamera();
                else fail("Allow camera access in Android settings or choose an existing receipt photo.");
            });

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView()).setAppearanceLightStatusBars(false);
        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView()).setAppearanceLightNavigationBars(false);
        setContentView(R.layout.activity_receipt_camera);
        View root = findViewById(R.id.receipt_camera_root);
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            Insets safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
            return insets;
        });
        viewfinder = findViewById(R.id.receipt_viewfinder);
        shutter = findViewById(R.id.receipt_shutter);
        light = findViewById(R.id.receipt_torch);
        message = findViewById(R.id.receipt_camera_message);
        findViewById(R.id.receipt_close_camera).setOnClickListener(view -> finish());
        shutter.setOnClickListener(view -> takePhoto());
        light.setOnClickListener(view -> {
            if (camera != null) camera.getCameraControl().enableTorch(!Boolean.TRUE.equals(light.getTag()));
        });
        viewfinder.setOnTouchListener((view, event) -> {
            if (camera == null) return false;
            if (event.getAction() == MotionEvent.ACTION_UP) {
                view.performClick();
                camera.getCameraControl().startFocusAndMetering(new FocusMeteringAction.Builder(
                        viewfinder.getMeteringPointFactory().createPoint(event.getX(), event.getY()))
                        .setAutoCancelDuration(3, TimeUnit.SECONDS).build());
            }
            return true;
        });
        viewfinder.getPreviewStreamState().observe(this, stateValue ->
                shutter.setEnabled(capture != null && inProgress == null && stateValue == PreviewView.StreamState.STREAMING));
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) openCamera();
        else cameraPermission.launch(Manifest.permission.CAMERA);
    }

    private void openCamera() {
        var ready = ProcessCameraProvider.getInstance(this);
        ready.addListener(() -> {
            if (isFinishing() || isDestroyed()) return;
            try {
                ProcessCameraProvider provider = ready.get();
                CameraSelector selector = provider.hasCamera(CameraSelector.DEFAULT_BACK_CAMERA)
                        ? CameraSelector.DEFAULT_BACK_CAMERA : CameraSelector.DEFAULT_FRONT_CAMERA;
                Preview preview = new Preview.Builder().build();
                preview.setSurfaceProvider(viewfinder.getSurfaceProvider());
                ResolutionSelector resolution = new ResolutionSelector.Builder()
                        .setResolutionStrategy(new ResolutionStrategy(new Size(2560, 1920),
                                ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER))
                        .build();
                capture = new ImageCapture.Builder()
                        .setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY)
                        .setResolutionSelector(resolution).setJpegQuality(90).build();
                camera = provider.bindToLifecycle(this, selector, preview, capture);
                if (camera.getCameraInfo().hasFlashUnit()) {
                    light.setVisibility(View.VISIBLE);
                    camera.getCameraInfo().getTorchState().observe(this, state -> {
                        boolean enabled = state == TorchState.ON;
                        light.setTag(enabled);
                        light.setText(enabled ? R.string.receipt_torch_on : R.string.receipt_torch_off);
                    });
                }
                message.setText(R.string.receipt_camera_guide);
            } catch (Exception error) {
                fail("The camera is unavailable. You can choose an existing receipt photo.");
            }
        }, ContextCompat.getMainExecutor(this));
    }

    private void takePhoto() {
        if (capture == null || inProgress != null) return;
        final File file;
        try {
            file = File.createTempFile("receipt-camera-", ".jpg", getCacheDir());
        } catch (IOException error) {
            message.setText(R.string.receipt_capture_failed);
            return;
        }
        inProgress = file;
        shutter.setEnabled(false);
        message.setText(R.string.receipt_capturing);
        capture.setTargetRotation(viewfinder.getDisplay() == null ? Surface.ROTATION_0 : viewfinder.getDisplay().getRotation());
        capture.takePicture(new ImageCapture.OutputFileOptions.Builder(file).build(),
                ContextCompat.getMainExecutor(this), new ImageCapture.OnImageSavedCallback() {
            @Override
            public void onImageSaved(@NonNull ImageCapture.OutputFileResults result) {
                inProgress = null;
                if (isFinishing() || isDestroyed()) {
                    file.delete();
                    return;
                }
                setResult(RESULT_OK, new Intent().putExtra(PHOTO, file.getName()));
                finish();
            }

            @Override
            public void onError(@NonNull ImageCaptureException error) {
                file.delete();
                inProgress = null;
                if (!isFinishing() && !isDestroyed()) {
                    shutter.setEnabled(viewfinder.getPreviewStreamState().getValue() == PreviewView.StreamState.STREAMING);
                    message.setText(R.string.receipt_capture_failed);
                }
            }
        });
    }

    private void fail(String message) {
        setResult(RESULT_CANCELED, new Intent().putExtra(ERROR, message));
        finish();
    }

    @Override
    protected void onDestroy() {
        if (inProgress != null) inProgress.delete();
        super.onDestroy();
    }
}
